import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { NOMBRE_ESTADO_REVISION, nombrePeriodo, tienePermiso, type EstadoRevision } from '@rer/compartido';
import { PoolClient } from 'pg';
import { BitacoraService } from '../comun/bitacora.service';
import { Contexto, DbService } from '../comun/db.service';
import type { OrigenPeticion, UsuarioActual } from '../comun/peticion';
import { aplicarReglas } from './motor-reglas';

const EDITABLES = ['PENDIENTE', 'PROCESADO_CON_OBSERVACIONES'];
const EVENTO: Record<EstadoRevision, string> = {
  CONTABILIZADA: 'COMPROBANTE_CONTABILIZADO',
  EXCLUIDA: 'COMPROBANTE_EXCLUIDO',
  POR_REVISAR: 'COMPROBANTE_POR_REVISAR',
};

/** A14 · Decisiones humanas sobre los comprobantes (RF-11, RF-12 y RF-23) y reaplicación de reglas. */
@Injectable()
export class RevisionService {
  constructor(
    private readonly db: DbService,
    private readonly bitacora: BitacoraService,
  ) {}

  /** Contabilizar, excluir (con motivo) o devolver a «Por revisar», uno o muchos a la vez. Cada cambio queda en la bitácora. */
  decidir(ctx: Contexto, clienteId: string, anioMes: string, d: { ids: string[]; estado: EstadoRevision; motivo?: string }, actor: UsuarioActual, origen: OrigenPeticion) {
    return this.db.transaccion(ctx, async (db) => {
      const periodo = await this.periodoEditable(db, clienteId, anioMes, actor);
      await this.verificarIds(db, clienteId, periodo.id, d.ids);
      const motivo = d.estado === 'EXCLUIDA' ? d.motivo!.trim() : null;
      const { rows } = await db.query<{ detalle: { comprobante: string; desde: EstadoRevision; motivo_anterior: string | null } }>(
        `WITH antes AS (
           SELECT id, estado_revision, motivo_exclusion FROM comprobante
            WHERE cliente_id = $1 AND periodo_id = $2 AND id = ANY($3::uuid[]) FOR UPDATE
         ), cambiados AS (
           UPDATE comprobante c SET estado_revision = $4::text, motivo_exclusion = $5::text, decidido_por = $6::uuid, decidido_en = now()
             FROM antes a
            WHERE c.id = a.id AND (a.estado_revision <> $4 OR a.motivo_exclusion IS DISTINCT FROM $5)
           RETURNING c.*, a.estado_revision AS desde, a.motivo_exclusion AS motivo_anterior
         )
         INSERT INTO bitacora (categoria, evento, usuario_id, cliente_id, periodo_id, detalle, ip)
         SELECT 'REVISION', $7::text, $6::uuid, $1::uuid, $2::uuid,
                jsonb_build_object('comprobante', id, 'car', car, 'registro', registro, 'documento', serie || '-' || numero,
                                   'ruc', ruc_contraparte, 'total', total, 'desde', desde, 'hacia', $4::text,
                                   'motivo', $5::text, 'motivo_anterior', motivo_anterior),
                $8::inet
           FROM cambiados
         RETURNING detalle`,
        [clienteId, periodo.id, d.ids, d.estado, motivo, actor.id, EVENTO[d.estado], origen.ip],
      );
      const cambiados = rows.length;
      return {
        cambiados,
        sinCambio: d.ids.length - cambiados,
        anteriores: rows.map((r) => ({ id: r.detalle.comprobante, estado: r.detalle.desde, motivo: r.detalle.motivo_anterior })),
        mensaje: cambiados === 0
          ? 'No cambió nada: ya estaban en ese estado.'
          : `${cambiados} ${cambiados === 1 ? 'comprobante pasó' : 'comprobantes pasaron'} a «${NOMBRE_ESTADO_REVISION[d.estado]}».`,
      };
    });
  }

  /** RF-23: borra el comprobante; la bitácora conserva CAR, RUC, serie-número e importe. Se recupera volviéndolo a traer de SIRE. */
  eliminar(ctx: Contexto, clienteId: string, anioMes: string, ids: string[], actor: UsuarioActual, origen: OrigenPeticion) {
    return this.db.transaccion(ctx, async (db) => {
      const periodo = await this.periodoEditable(db, clienteId, anioMes, actor);
      await this.verificarIds(db, clienteId, periodo.id, ids);
      const { rowCount } = await db.query(
        `WITH borrados AS (
           DELETE FROM comprobante WHERE cliente_id = $1 AND periodo_id = $2 AND id = ANY($3::uuid[])
           RETURNING id, car, registro, serie, numero, ruc_contraparte, razon_social_contraparte, total, estado_revision
         )
         INSERT INTO bitacora (categoria, evento, usuario_id, cliente_id, periodo_id, detalle, ip)
         SELECT 'ELIMINACION', 'COMPROBANTE_ELIMINADO', $4::uuid, $1::uuid, $2::uuid,
                jsonb_build_object('comprobante', id, 'car', car, 'registro', registro, 'documento', serie || '-' || numero,
                                   'ruc', ruc_contraparte, 'razon_social', razon_social_contraparte, 'total', total, 'estado', estado_revision),
                $5::inet
           FROM borrados`,
        [clienteId, periodo.id, ids, actor.id, origen.ip],
      );
      await aplicarReglas(db, clienteId, periodo.id);
      const n = rowCount ?? 0;
      return { eliminados: n, mensaje: `${n} ${n === 1 ? 'comprobante eliminado' : 'comprobantes eliminados'}. Si sigue en SIRE, vuelve como «Por revisar» al traerlo otra vez.` };
    });
  }

  /** Vuelve a calcular las alertas del mes con las reglas vigentes (después de cambiar una regla o un proveedor observado). */
  reaplicarReglas(ctx: Contexto, clienteId: string, anioMes: string, actor: UsuarioActual, origen: OrigenPeticion) {
    return this.db.transaccion(ctx, async (db) => {
      const periodo = await this.periodoEditable(db, clienteId, anioMes, actor);
      const r = await aplicarReglas(db, clienteId, periodo.id);
      await this.bitacora.registrar(
        { categoria: 'REGLA', evento: 'REGLAS_APLICADAS', usuarioId: actor.id, clienteId, periodoId: periodo.id, detalle: { ...r, motivo: 'Aplicadas a pedido' }, ip: origen.ip },
        db,
      );
      return { ...r, mensaje: `Reglas aplicadas: ${r.alertas} ${r.alertas === 1 ? 'alerta' : 'alertas'}.` };
    });
  }

  private async verificarIds(db: PoolClient, clienteId: string, periodoId: string, ids: string[]) {
    const unicos = [...new Set(ids)];
    const { rows } = await db.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM comprobante WHERE cliente_id = $1 AND periodo_id = $2 AND id = ANY($3::uuid[])`,
      [clienteId, periodoId, unicos],
    );
    if (rows[0].n !== unicos.length) throw new NotFoundException({ mensaje: 'Algún comprobante ya no está en este mes. Vuelve a cargar la lista.' });
  }

  /** Se decide mientras el mes está en preparación; en revisión solo el contador. Validado o declarado: no. */
  private async periodoEditable(db: PoolClient, clienteId: string, anioMes: string, actor: UsuarioActual) {
    const { rows } = await db.query<{ id: string; estado: string; cliente_estado: string }>(
      `SELECT p.id, p.estado, c.estado AS cliente_estado FROM periodo p JOIN cliente c ON c.id = p.cliente_id
        WHERE p.cliente_id = $1 AND p.anio_mes = $2 FOR UPDATE OF p`,
      [clienteId, anioMes],
    );
    const p = rows[0];
    if (!p) throw new NotFoundException({ mensaje: `${nombrePeriodo(anioMes)} no está abierto para esta empresa.` });
    if (p.cliente_estado !== 'ACTIVO') throw new ConflictException({ mensaje: 'La empresa está dada de baja.' });
    const enRevision = p.estado === 'EN_REVISION_HUMANA' && tienePermiso(actor.roles, 'periodo.validar');
    if (!EDITABLES.includes(p.estado) && !enRevision) {
      throw new ConflictException({
        mensaje: p.estado === 'EN_REVISION_HUMANA'
          ? 'El mes está en revisión del contador: solo él puede cambiar comprobantes. Pídele que lo devuelva.'
          : 'El mes ya fue validado o declarado: no se pueden cambiar comprobantes. El contador debe reabrirlo.',
      });
    }
    return p;
  }
}

export function validarParametros(actuales: Record<string, unknown>, nuevos: Record<string, unknown>) {
  for (const [clave, valor] of Object.entries(actuales)) {
    const nuevo = nuevos[clave];
    if (nuevo === undefined) throw new BadRequestException({ mensaje: `Falta el parámetro «${clave}».` });
    if (Array.isArray(valor) !== Array.isArray(nuevo)) throw new BadRequestException({ mensaje: `El parámetro «${clave}» no tiene el formato esperado.` });
  }
  const sobrantes = Object.keys(nuevos).filter((k) => !(k in actuales));
  if (sobrantes.length) throw new BadRequestException({ mensaje: `La regla no usa el parámetro «${sobrantes[0]}».` });
}
