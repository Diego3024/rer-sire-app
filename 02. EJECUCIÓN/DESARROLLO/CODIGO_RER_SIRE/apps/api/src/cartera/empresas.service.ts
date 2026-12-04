import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import type { CrearEmpresa } from '@rer/compartido';
import { PoolClient } from 'pg';
import { BitacoraService } from '../comun/bitacora.service';
import { Contexto, DbService } from '../comun/db.service';
import type { OrigenPeticion, UsuarioActual } from '../comun/peticion';

const COLUMNAS_LISTA = `
  c.id, c.ruc, c.razon_social AS "razonSocial", c.domicilio_fiscal AS "domicilioFiscal", c.estado,
  to_char(c.fecha_baja, 'YYYY-MM-DD') AS "fechaBaja", c.motivo_baja AS "motivoBaja",
  CASE WHEN t.id IS NULL THEN NULL ELSE json_build_object('asignacionId', t.id, 'usuarioId', tu.id, 'nombre', tu.nombre) END AS titular,
  CASE WHEN a.id IS NULL THEN NULL ELSE json_build_object('asignacionId', a.id, 'usuarioId', au.id, 'nombre', au.nombre) END AS apoyo,
  CASE WHEN cr.id IS NULL THEN NULL ELSE json_build_object('registradaEn', cr.registrada_en, 'registradaPor', cu.nombre) END AS credencial`;

const UNIONES_LISTA = `
  LEFT JOIN asignacion t ON t.cliente_id = c.id AND t.tipo = 'TITULAR' AND t.vigente_hasta IS NULL
  LEFT JOIN usuario tu ON tu.id = t.usuario_id
  LEFT JOIN asignacion a ON a.cliente_id = c.id AND a.tipo = 'APOYO' AND a.vigente_hasta IS NULL
  LEFT JOIN usuario au ON au.id = a.usuario_id
  LEFT JOIN credencial_sire cr ON cr.cliente_id = c.id
  LEFT JOIN usuario cu ON cu.id = cr.registrada_por`;

@Injectable()
export class EmpresasService {
  constructor(private readonly db: DbService, private readonly bitacora: BitacoraService) {}

  /** Cartera visible para el usuario (RLS) con el estado del periodo elegido en la barra superior. */
  listar(ctx: Contexto, filtro: { estado: 'ACTIVO' | 'BAJA'; buscar?: string; periodo?: string }) {
    const termino = filtro.buscar?.replace(/\s+/g, ' ').trim() || null;
    const sinAcentos = (expr: string) => `translate(lower(${expr}), 'áéíóúäëïöüàèìòùâêîôû', 'aeiouaeiouaeiouaeiou')`;
    return this.db.transaccion(ctx, async (db) => {
      const { rows } = await db.query(
        `SELECT ${COLUMNAS_LISTA},
                CASE WHEN p.id IS NULL THEN NULL ELSE json_build_object('id', p.id, 'estado', p.estado) END AS periodo,
                coalesce(p.fecha_vencimiento, vencimiento_de($3, c.ultimo_digito_ruc)) AS vencimiento
           FROM cliente c ${UNIONES_LISTA}
           LEFT JOIN periodo p ON p.cliente_id = c.id AND p.anio_mes = $3
          WHERE c.estado = $1
            AND ($2::text IS NULL OR c.ruc LIKE '%' || $2 || '%' OR ${sinAcentos('c.razon_social')} LIKE '%' || ${sinAcentos('$2')} || '%')
          ORDER BY c.razon_social`,
        [filtro.estado, termino, filtro.periodo ?? null],
      );
      return rows;
    });
  }

  ficha(ctx: Contexto, clienteId: string) {
    return this.db.transaccion(ctx, async (db) => {
      const { rows } = await db.query(
        `SELECT ${COLUMNAS_LISTA}, to_char(c.creado_en, 'YYYY-MM-DD"T"HH24:MI:SSOF') AS "creadoEn",
                c.reactivado_en AS "reactivadoEn"
           FROM cliente c ${UNIONES_LISTA} WHERE c.id = $1`,
        [clienteId],
      );
      if (!rows[0]) throw new NotFoundException({ mensaje: 'Empresa no encontrada.' });
      const asignaciones = await db.query(
        `SELECT a.id, a.tipo, a.vigente_desde AS "vigenteDesde", a.vigente_hasta AS "vigenteHasta",
                a.motivo, a.motivo_fin AS "motivoFin", u.nombre AS usuario, ap.nombre AS "asignadoPor", rp.nombre AS "retiradoPor"
           FROM asignacion a
           JOIN usuario u ON u.id = a.usuario_id
           JOIN usuario ap ON ap.id = a.asignado_por
           LEFT JOIN usuario rp ON rp.id = a.retirado_por
          WHERE a.cliente_id = $1
          ORDER BY a.vigente_hasta IS NULL DESC, a.vigente_desde DESC`,
        [clienteId],
      );
      const periodos = await db.query(
        `SELECT id, anio_mes AS "anioMes", estado, to_char(fecha_vencimiento, 'YYYY-MM-DD') AS vencimiento,
                numero_orden_declaracion AS "numeroOrden", creado_por_sistema AS automatico
           FROM periodo WHERE cliente_id = $1 ORDER BY anio_mes DESC`,
        [clienteId],
      );
      return { ...rows[0], asignaciones: asignaciones.rows, periodos: periodos.rows };
    });
  }

  // RF-20: alta de empresa por el Administrador.
  registrar(ctx: Contexto, datos: CrearEmpresa, actor: UsuarioActual, origen: OrigenPeticion) {
    return this.db.transaccion(ctx, async (db) => {
      const existe = await db.query<{ estado: string }>('SELECT estado FROM cliente WHERE ruc = $1', [datos.ruc]);
      if (existe.rows[0]) {
        throw new ConflictException({
          mensaje: existe.rows[0].estado === 'BAJA'
            ? 'Esa empresa ya estuvo registrada y está dada de baja. Búscala en «Dadas de baja» y reactívala.'
            : 'Ya existe una empresa con ese RUC.',
        });
      }
      const { rows } = await db.query<{ id: string }>(
        `INSERT INTO cliente (ruc, razon_social, domicilio_fiscal, creado_por) VALUES ($1, $2, $3, $4) RETURNING id`,
        [datos.ruc, datos.razonSocial, datos.domicilioFiscal ?? null, actor.id],
      );
      await this.bitacora.registrar(
        { categoria: 'EMPRESA', evento: 'EMPRESA_REGISTRADA', usuarioId: actor.id, clienteId: rows[0].id, detalle: { ruc: datos.ruc, razon_social: datos.razonSocial }, ip: origen.ip },
        db,
      );
      return { id: rows[0].id };
    });
  }

  editar(ctx: Contexto, clienteId: string, cambios: { razonSocial?: string; domicilioFiscal?: string }, actor: UsuarioActual, origen: OrigenPeticion) {
    return this.db.transaccion(ctx, async (db) => {
      const c = await this.leer(db, clienteId);
      const campos: Array<[string, string, string | null, string | null]> = [];
      if (cambios.razonSocial !== undefined && cambios.razonSocial !== c.razon_social) campos.push(['razon_social', 'razonSocial', c.razon_social, cambios.razonSocial]);
      const domicilio = cambios.domicilioFiscal === undefined ? undefined : cambios.domicilioFiscal || null;
      if (domicilio !== undefined && domicilio !== c.domicilio_fiscal) campos.push(['domicilio_fiscal', 'domicilioFiscal', c.domicilio_fiscal, domicilio]);
      for (const [columna, , anterior, nuevo] of campos) {
        await db.query(`UPDATE cliente SET ${columna} = $2 WHERE id = $1`, [clienteId, nuevo]);
        await this.bitacora.registrar(
          { categoria: 'EMPRESA', evento: 'EMPRESA_EDITADA', usuarioId: actor.id, clienteId, detalle: { campo: columna, anterior, nuevo }, ip: origen.ip },
          db,
        );
      }
      return { mensaje: campos.length ? 'Cambios guardados.' : 'No hubo cambios.' };
    });
  }

  // RF-20: la baja conserva el historial, retira las asignaciones y elimina la credencial SIRE.
  darDeBaja(ctx: Contexto, clienteId: string, fechaBaja: string, motivo: string, actor: UsuarioActual, origen: OrigenPeticion) {
    return this.db.transaccion(ctx, async (db) => {
      const c = await this.leer(db, clienteId);
      if (c.estado === 'BAJA') throw new ConflictException({ mensaje: 'La empresa ya está dada de baja.' });
      await db.query(`UPDATE cliente SET estado = 'BAJA', fecha_baja = $2, motivo_baja = $3 WHERE id = $1`, [clienteId, fechaBaja, motivo]);
      const retiradas = await db.query<{ id: string; usuario_id: string; tipo: string }>(
        `UPDATE asignacion SET vigente_hasta = now(), motivo_fin = 'Baja de la empresa', retirado_por = $2
          WHERE cliente_id = $1 AND vigente_hasta IS NULL RETURNING id, usuario_id, tipo`,
        [clienteId, actor.id],
      );
      for (const a of retiradas.rows) {
        await this.bitacora.registrar(
          { categoria: 'ASIGNACION', evento: 'ASIGNACION_RETIRADA', usuarioId: actor.id, clienteId, detalle: { asignacion: a.id, usuario: a.usuario_id, tipo: a.tipo, motivo: 'Baja de la empresa' }, ip: origen.ip },
          db,
        );
      }
      const credencial = await db.query('DELETE FROM credencial_sire WHERE cliente_id = $1', [clienteId]);
      if (credencial.rowCount) {
        await this.bitacora.registrar(
          { categoria: 'SEGURIDAD', evento: 'CREDENCIAL_ELIMINADA', usuarioId: actor.id, clienteId, detalle: { motivo: 'Baja de la empresa' }, ip: origen.ip },
          db,
        );
      }
      await this.bitacora.registrar(
        { categoria: 'EMPRESA', evento: 'EMPRESA_BAJA', usuarioId: actor.id, clienteId, detalle: { ruc: c.ruc, fecha_baja: fechaBaja, motivo }, ip: origen.ip },
        db,
      );
      return { mensaje: 'Empresa dada de baja. Su historial sigue disponible.' };
    });
  }

  reactivar(ctx: Contexto, clienteId: string, motivo: string, actor: UsuarioActual, origen: OrigenPeticion) {
    return this.db.transaccion(ctx, async (db) => {
      const c = await this.leer(db, clienteId);
      if (c.estado === 'ACTIVO') throw new ConflictException({ mensaje: 'La empresa ya está activa.' });
      await db.query(
        `UPDATE cliente SET estado = 'ACTIVO', fecha_baja = NULL, motivo_baja = NULL, reactivado_en = now(), reactivado_por = $2 WHERE id = $1`,
        [clienteId, actor.id],
      );
      await this.bitacora.registrar(
        { categoria: 'EMPRESA', evento: 'EMPRESA_REACTIVADA', usuarioId: actor.id, clienteId, detalle: { motivo, baja_anterior: { fecha: c.fecha_baja, motivo: c.motivo_baja } }, ip: origen.ip },
        db,
      );
      return { mensaje: 'Empresa reactivada. Asígnale un titular.' };
    });
  }

  private async leer(db: PoolClient, clienteId: string) {
    const { rows } = await db.query<{ ruc: string; razon_social: string; domicilio_fiscal: string | null; estado: string; fecha_baja: string | null; motivo_baja: string | null }>(
      `SELECT ruc, razon_social, domicilio_fiscal, estado, to_char(fecha_baja, 'YYYY-MM-DD') AS fecha_baja, motivo_baja
         FROM cliente WHERE id = $1 FOR UPDATE`,
      [clienteId],
    );
    if (!rows[0]) throw new NotFoundException({ mensaje: 'Empresa no encontrada.' });
    return rows[0];
  }
}
