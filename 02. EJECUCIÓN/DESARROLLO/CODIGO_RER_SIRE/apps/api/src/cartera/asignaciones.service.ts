import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import type { Asignar, Rol } from '@rer/compartido';
import { PoolClient } from 'pg';
import { BitacoraService } from '../comun/bitacora.service';
import { Contexto, DbService } from '../comun/db.service';
import type { OrigenPeticion, UsuarioActual } from '../comun/peticion';

interface FilaAsignacion {
  id: string;
  usuario_id: string;
  tipo: 'TITULAR' | 'APOYO';
}

/**
 * RF-19: cada empresa activa tiene un practicante titular y, cuando hace falta, un apoyo temporal
 * (otro practicante o el contador). El apoyo se retira o pasa a titular; todo queda con motivo.
 */
@Injectable()
export class AsignacionesService {
  constructor(private readonly db: DbService, private readonly bitacora: BitacoraService) {}

  asignar(ctx: Contexto, clienteId: string, datos: Asignar, actor: UsuarioActual, origen: OrigenPeticion) {
    return this.db.transaccion(ctx, async (db) => {
      await this.empresaActiva(db, clienteId);
      const persona = await this.persona(db, datos.usuarioId);
      if (datos.tipo === 'TITULAR' && !persona.roles.includes('PRACTICANTE')) {
        throw new ConflictException({ mensaje: 'El titular debe tener el rol Practicante.' });
      }
      if (datos.tipo === 'APOYO' && !persona.roles.includes('PRACTICANTE') && !persona.roles.includes('CONTADOR')) {
        throw new ConflictException({ mensaje: 'El apoyo debe ser un practicante o el contador.' });
      }
      const vigentes = await this.vigentes(db, clienteId);
      const titular = vigentes.find((a) => a.tipo === 'TITULAR');
      const apoyo = vigentes.find((a) => a.tipo === 'APOYO');
      const propia = vigentes.find((a) => a.usuario_id === datos.usuarioId);

      if (datos.tipo === 'TITULAR') {
        if (titular?.usuario_id === datos.usuarioId) throw new ConflictException({ mensaje: `${persona.nombre} ya es titular de esta empresa.` });
        if (titular) await this.cerrar(db, clienteId, titular, `Cambio de titular: ${datos.motivo}`, actor, origen);
        if (propia) await this.cerrar(db, clienteId, propia, 'Pasa a ser titular', actor, origen);
      } else {
        if (propia) throw new ConflictException({ mensaje: `${persona.nombre} ya trabaja esta empresa como ${propia.tipo === 'TITULAR' ? 'titular' : 'apoyo'}.` });
        if (apoyo) throw new ConflictException({ mensaje: 'La empresa ya tiene un apoyo temporal. Retíralo antes de asignar otro.' });
      }
      const id = await this.abrir(db, clienteId, datos.usuarioId, datos.tipo, datos.motivo, actor, origen);
      return { id };
    });
  }

  retirar(ctx: Contexto, clienteId: string, asignacionId: string, motivo: string, actor: UsuarioActual, origen: OrigenPeticion) {
    return this.db.transaccion(ctx, async (db) => {
      const a = (await this.vigentes(db, clienteId)).find((x) => x.id === asignacionId);
      if (!a) throw new NotFoundException({ mensaje: 'Esa asignación no está vigente.' });
      await this.cerrar(db, clienteId, a, motivo, actor, origen);
      return { mensaje: a.tipo === 'TITULAR' ? 'Titular retirado. La empresa queda sin titular.' : 'Apoyo temporal retirado.' };
    });
  }

  /** El apoyo pasa a titular cuando el titular no vuelve. */
  promover(ctx: Contexto, clienteId: string, asignacionId: string, motivo: string, actor: UsuarioActual, origen: OrigenPeticion) {
    return this.db.transaccion(ctx, async (db) => {
      await this.empresaActiva(db, clienteId);
      const vigentes = await this.vigentes(db, clienteId);
      const apoyo = vigentes.find((x) => x.id === asignacionId && x.tipo === 'APOYO');
      if (!apoyo) throw new NotFoundException({ mensaje: 'Ese apoyo temporal no está vigente.' });
      const persona = await this.persona(db, apoyo.usuario_id);
      if (!persona.roles.includes('PRACTICANTE')) throw new ConflictException({ mensaje: 'El titular debe tener el rol Practicante.' });
      const titular = vigentes.find((x) => x.tipo === 'TITULAR');
      if (titular) await this.cerrar(db, clienteId, titular, `Su apoyo pasa a titular: ${motivo}`, actor, origen);
      await this.cerrar(db, clienteId, apoyo, 'Pasa a ser titular', actor, origen);
      const id = await this.abrir(db, clienteId, apoyo.usuario_id, 'TITULAR', motivo, actor, origen);
      return { id };
    });
  }

  private async abrir(db: PoolClient, clienteId: string, usuarioId: string, tipo: string, motivo: string, actor: UsuarioActual, origen: OrigenPeticion) {
    const { rows } = await db.query<{ id: string }>(
      `INSERT INTO asignacion (cliente_id, usuario_id, tipo, motivo, asignado_por) VALUES ($1, $2, $3, $4, $5) RETURNING id`,
      [clienteId, usuarioId, tipo, motivo, actor.id],
    );
    await this.bitacora.registrar(
      { categoria: 'ASIGNACION', evento: 'ASIGNACION_CREADA', usuarioId: actor.id, clienteId, detalle: { asignacion: rows[0].id, usuario: usuarioId, tipo, motivo }, ip: origen.ip },
      db,
    );
    return rows[0].id;
  }

  private async cerrar(db: PoolClient, clienteId: string, a: FilaAsignacion, motivo: string, actor: UsuarioActual, origen: OrigenPeticion) {
    await db.query(
      'UPDATE asignacion SET vigente_hasta = now(), motivo_fin = $2, retirado_por = $3 WHERE id = $1',
      [a.id, motivo, actor.id],
    );
    await this.bitacora.registrar(
      { categoria: 'ASIGNACION', evento: 'ASIGNACION_RETIRADA', usuarioId: actor.id, clienteId, detalle: { asignacion: a.id, usuario: a.usuario_id, tipo: a.tipo, motivo }, ip: origen.ip },
      db,
    );
  }

  private async vigentes(db: PoolClient, clienteId: string): Promise<FilaAsignacion[]> {
    const { rows } = await db.query<FilaAsignacion>(
      'SELECT id, usuario_id, tipo FROM asignacion WHERE cliente_id = $1 AND vigente_hasta IS NULL FOR UPDATE',
      [clienteId],
    );
    return rows;
  }

  private async empresaActiva(db: PoolClient, clienteId: string) {
    const { rows } = await db.query<{ estado: string }>('SELECT estado FROM cliente WHERE id = $1 FOR UPDATE', [clienteId]);
    if (!rows[0]) throw new NotFoundException({ mensaje: 'Empresa no encontrada.' });
    if (rows[0].estado !== 'ACTIVO') throw new ConflictException({ mensaje: 'La empresa está dada de baja.' });
  }

  private async persona(db: PoolClient, usuarioId: string) {
    const { rows } = await db.query<{ nombre: string; estado: string; roles: Rol[] }>(
      `SELECT nombre, estado, ARRAY(SELECT rol FROM usuario_rol WHERE usuario_id = u.id) AS roles FROM usuario u WHERE id = $1`,
      [usuarioId],
    );
    if (!rows[0]) throw new NotFoundException({ mensaje: 'Usuario no encontrado.' });
    if (rows[0].estado !== 'ACTIVO') throw new ConflictException({ mensaje: `${rows[0].nombre} está desactivado.` });
    return rows[0];
  }
}
