import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import type { Severidad } from '@rer/compartido';
import { BitacoraService } from '../comun/bitacora.service';
import { Contexto, DbService } from '../comun/db.service';
import type { OrigenPeticion, UsuarioActual } from '../comun/peticion';
import { validarParametros } from './revision.service';

const COLUMNAS = `r.id, r.codigo, r.version, r.registro, r.nombre, r.descripcion, r.severidad, r.activa, r.parametros, r.estado,
                  r.vigente_desde AS "vigenteDesde", r.vigente_hasta AS "vigenteHasta", r.motivo, r.creado_en AS "creadoEn",
                  cu.nombre AS "creadoPor", r.aprobado_en AS "aprobadoEn", au.nombre AS "aprobadoPor"`;

/**
 * A14 · Reglas del estudio con versiones y vigencias. El administrador o el contador proponen una versión
 * con motivo; el contador la aprueba y desde ese momento es la vigente (RC-1: todo queda en la bitácora).
 */
@Injectable()
export class ReglasService {
  constructor(
    private readonly db: DbService,
    private readonly bitacora: BitacoraService,
  ) {}

  listar(ctx: Contexto) {
    return this.db.transaccion(ctx, async (db) => {
      const { rows } = await db.query(
        `SELECT ${COLUMNAS} FROM regla r
           LEFT JOIN usuario cu ON cu.id = r.creado_por LEFT JOIN usuario au ON au.id = r.aprobado_por
          ORDER BY r.codigo, r.version DESC`,
      );
      const porCodigo = new Map<string, { codigo: string; vigente: unknown; propuesta: unknown; historial: unknown[] }>();
      for (const r of rows) {
        const g = porCodigo.get(r.codigo) ?? { codigo: r.codigo, vigente: null, propuesta: null, historial: [] as unknown[] };
        if (r.estado === 'VIGENTE') g.vigente = r;
        else if (r.estado === 'PROPUESTA') g.propuesta = r;
        else g.historial.push(r);
        porCodigo.set(r.codigo, g);
      }
      return [...porCodigo.values()];
    });
  }

  proponer(ctx: Contexto, codigo: string, d: { severidad: Severidad; activa: boolean; parametros: Record<string, unknown>; motivo: string }, actor: UsuarioActual, origen: OrigenPeticion) {
    return this.db.transaccion(ctx, async (db) => {
      const { rows } = await db.query(`SELECT * FROM regla WHERE codigo = $1 AND estado = 'VIGENTE' FOR UPDATE`, [codigo]);
      const vigente = rows[0];
      if (!vigente) throw new NotFoundException({ mensaje: 'Regla no encontrada.' });
      validarParametros(vigente.parametros, d.parametros);
      const pendiente = await db.query(`SELECT 1 FROM regla WHERE codigo = $1 AND estado = 'PROPUESTA'`, [codigo]);
      if (pendiente.rowCount) throw new ConflictException({ mensaje: 'Esta regla ya tiene una versión esperando aprobación. Apruébala o recházala primero.' });
      const { rows: [nueva] } = await db.query(
        `INSERT INTO regla (codigo, version, registro, nombre, descripcion, severidad, activa, parametros, estado, motivo, creado_por)
         SELECT codigo, (SELECT max(version) + 1 FROM regla WHERE codigo = $1), registro, nombre, descripcion, $2, $3, $4, 'PROPUESTA', $5, $6
           FROM regla WHERE id = $7
         RETURNING id, version`,
        [codigo, d.severidad, d.activa, JSON.stringify(d.parametros), d.motivo, actor.id, vigente.id],
      );
      await this.bitacora.registrar(
        { categoria: 'REGLA', evento: 'REGLA_PROPUESTA', usuarioId: actor.id, detalle: { codigo, version: nueva.version, severidad: d.severidad, activa: d.activa, parametros: d.parametros, motivo: d.motivo }, ip: origen.ip },
        db,
      );
      return { id: nueva.id, version: nueva.version, mensaje: `Versión ${nueva.version} propuesta. El contador debe aprobarla para que se aplique.` };
    });
  }

  aprobar(ctx: Contexto, id: string, actor: UsuarioActual, origen: OrigenPeticion) {
    return this.db.transaccion(ctx, async (db) => {
      const r = await this.propuesta(db, id);
      await db.query(`UPDATE regla SET estado = 'REEMPLAZADA', vigente_hasta = now() WHERE codigo = $1 AND estado = 'VIGENTE'`, [r.codigo]);
      await db.query(`UPDATE regla SET estado = 'VIGENTE', vigente_desde = now(), aprobado_por = $2, aprobado_en = now() WHERE id = $1`, [id, actor.id]);
      await this.bitacora.registrar(
        { categoria: 'REGLA', evento: 'REGLA_APROBADA', usuarioId: actor.id, detalle: { codigo: r.codigo, version: r.version }, ip: origen.ip },
        db,
      );
      return { mensaje: `Versión ${r.version} vigente. Se aplica en las próximas cargas o al pulsar «Aplicar reglas» en cada mes.` };
    });
  }

  rechazar(ctx: Contexto, id: string, motivo: string, actor: UsuarioActual, origen: OrigenPeticion) {
    return this.db.transaccion(ctx, async (db) => {
      const r = await this.propuesta(db, id);
      await db.query(`UPDATE regla SET estado = 'RECHAZADA', aprobado_por = $2, aprobado_en = now() WHERE id = $1`, [id, actor.id]);
      await this.bitacora.registrar(
        { categoria: 'REGLA', evento: 'REGLA_RECHAZADA', usuarioId: actor.id, detalle: { codigo: r.codigo, version: r.version, motivo }, ip: origen.ip },
        db,
      );
      return { mensaje: `Versión ${r.version} rechazada. Sigue la vigente.` };
    });
  }

  proveedores(ctx: Contexto) {
    return this.db.transaccion(ctx, async (db) => {
      const { rows } = await db.query(
        `SELECT p.ruc, p.condicion, p.fuente, p.registrado_en AS "registradoEn", u.nombre AS "registradoPor"
           FROM proveedor_observado p JOIN usuario u ON u.id = p.registrado_por ORDER BY p.registrado_en DESC`,
      );
      return rows;
    });
  }

  agregarProveedor(ctx: Contexto, d: { ruc: string; condicion: string; fuente: string }, actor: UsuarioActual, origen: OrigenPeticion) {
    return this.db.transaccion(ctx, async (db) => {
      const { rowCount } = await db.query(
        `INSERT INTO proveedor_observado (ruc, condicion, fuente, registrado_por) VALUES ($1, $2, $3, $4) ON CONFLICT (ruc) DO NOTHING`,
        [d.ruc, d.condicion, d.fuente, actor.id],
      );
      if (!rowCount) throw new ConflictException({ mensaje: 'Ese RUC ya está en la lista.' });
      await this.bitacora.registrar({ categoria: 'REGLA', evento: 'PROVEEDOR_OBSERVADO_AGREGADO', usuarioId: actor.id, detalle: d, ip: origen.ip }, db);
      return { mensaje: `RUC ${d.ruc} agregado como ${d.condicion.toLowerCase()}. Pulsa «Aplicar reglas» en los meses abiertos para ver la alerta.` };
    });
  }

  quitarProveedor(ctx: Contexto, ruc: string, actor: UsuarioActual, origen: OrigenPeticion) {
    return this.db.transaccion(ctx, async (db) => {
      const { rows } = await db.query(`DELETE FROM proveedor_observado WHERE ruc = $1 RETURNING ruc, condicion, fuente`, [ruc]);
      if (!rows[0]) throw new NotFoundException({ mensaje: 'Ese RUC no está en la lista.' });
      await this.bitacora.registrar({ categoria: 'REGLA', evento: 'PROVEEDOR_OBSERVADO_RETIRADO', usuarioId: actor.id, detalle: rows[0], ip: origen.ip }, db);
      return { mensaje: `RUC ${ruc} retirado de la lista.` };
    });
  }

  private async propuesta(db: import('pg').PoolClient, id: string) {
    const { rows } = await db.query(`SELECT codigo, version, estado FROM regla WHERE id = $1 FOR UPDATE`, [id]);
    if (!rows[0]) throw new NotFoundException({ mensaje: 'Versión no encontrada.' });
    if (rows[0].estado !== 'PROPUESTA') throw new ConflictException({ mensaje: 'Esta versión ya no espera aprobación.' });
    return rows[0] as { codigo: string; version: number };
  }
}
