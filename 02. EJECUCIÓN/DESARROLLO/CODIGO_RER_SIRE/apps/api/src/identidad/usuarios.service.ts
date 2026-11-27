import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import type { CrearUsuario, Rol } from '@rer/compartido';
import { PoolClient } from 'pg';
import { BitacoraService } from '../comun/bitacora.service';
import { Contexto, DbService } from '../comun/db.service';
import type { OrigenPeticion, UsuarioActual } from '../comun/peticion';
import { contrasenaTemporal, hashContrasena } from './seguridad';

function traducirDuplicado(error: unknown): never {
  if (error && typeof error === 'object' && 'code' in error && 'constraint' in error && error.code === '23505') {
    if (error.constraint === 'usuario_nombre_unico_idx') {
      throw new ConflictException({ mensaje: 'Ya existe un usuario con ese nombre.' });
    }
    if (error.constraint === 'usuario_correo_key') {
      throw new ConflictException({ mensaje: 'Ya existe un usuario con ese correo.' });
    }
  }
  throw error;
}

export interface FilaListaUsuario {
  id: string;
  nombre: string;
  correo: string;
  roles: Rol[];
  estado: string;
  totpActivo: boolean;
  ultimoIngreso: string | null;
  empresasVigentes: number;
}

@Injectable()
export class UsuariosService {
  constructor(private readonly db: DbService, private readonly bitacora: BitacoraService) {}

  listar(ctx: Contexto): Promise<FilaListaUsuario[]> {
    return this.db.transaccion(ctx, async (db) => {
      const { rows } = await db.query<FilaListaUsuario>(
        `SELECT u.id, u.nombre, u.correo, u.estado, u.totp_activo AS "totpActivo", u.ultimo_ingreso AS "ultimoIngreso",
                ARRAY(SELECT rol FROM usuario_rol WHERE usuario_id = u.id ORDER BY rol) AS roles,
                (SELECT count(*)::int FROM asignacion a WHERE a.usuario_id = u.id AND a.vigente_hasta IS NULL) AS "empresasVigentes"
           FROM usuario u ORDER BY u.estado, u.nombre`,
      );
      return rows;
    });
  }

  // F-08: el Administrador crea la cuenta con una contraseña temporal que se muestra una sola vez.
  async crear(datos: CrearUsuario, actor: UsuarioActual, origen: OrigenPeticion) {
    const temporal = contrasenaTemporal();
    const hash = await hashContrasena(temporal);
    return this.db.transaccion({ usuarioId: actor.id, todos: true, clientes: [] }, async (db) => {
      const existe = await db.query('SELECT 1 FROM usuario WHERE correo = $1', [datos.correo]);
      if (existe.rowCount) throw new ConflictException({ mensaje: 'Ya existe un usuario con ese correo.' });
      const { rows } = await db.query<{ id: string }>(
        `INSERT INTO usuario (nombre, correo, hash_contrasena, debe_cambiar_contrasena, creado_por)
         VALUES ($1, $2, $3, true, $4) RETURNING id`,
        [datos.nombre, datos.correo, hash, actor.id],
      );
      const id = rows[0].id;
      await this.bitacora.registrar(
        { categoria: 'SEGURIDAD', evento: 'USUARIO_CREADO', usuarioId: actor.id, detalle: { usuario: id, nombre: datos.nombre, correo: datos.correo, roles: datos.roles }, ip: origen.ip },
        db,
      );
      await this.aplicarRoles(db, id, [], datos.roles, actor, origen);
      return { id, contrasenaTemporal: temporal };
    }).catch(traducirDuplicado);
  }

  // F-10: desactivar o reactivar. Antes de desactivar hay que reasignar la cartera.
  async editar(id: string, cambios: { nombre?: string; estado?: 'ACTIVO' | 'INACTIVO' }, actor: UsuarioActual, origen: OrigenPeticion) {
    return this.db.transaccion({ usuarioId: actor.id, todos: true, clientes: [] }, async (db) => {
      const u = await this.leer(db, id);
      if (cambios.nombre !== undefined && cambios.nombre !== u.nombre) {
        await db.query('UPDATE usuario SET nombre = $2 WHERE id = $1', [id, cambios.nombre]);
        await this.bitacora.registrar(
          { categoria: 'SEGURIDAD', evento: 'USUARIO_EDITADO', usuarioId: actor.id, detalle: { usuario: id, campo: 'nombre', anterior: u.nombre, nuevo: cambios.nombre }, ip: origen.ip },
          db,
        );
      }
      if (cambios.estado === 'INACTIVO' && u.estado === 'ACTIVO') {
        if (id === actor.id) throw new ConflictException({ mensaje: 'No puedes desactivar tu propia cuenta.' });
        const { rows } = await db.query<{ n: number }>(
          'SELECT count(*)::int AS n FROM asignacion WHERE usuario_id = $1 AND vigente_hasta IS NULL', [id],
        );
        if (rows[0].n > 0) {
          throw new ConflictException({ mensaje: `Antes de desactivarlo, reasigna su cartera (${rows[0].n} ${rows[0].n === 1 ? 'empresa' : 'empresas'}).` });
        }
        if (u.roles.includes('ADMINISTRADOR')) await this.exigirOtroAdministrador(db, id);
        await db.query(`UPDATE usuario SET estado = 'INACTIVO' WHERE id = $1`, [id]);
        await db.query('UPDATE sesion SET revocada_en = now() WHERE usuario_id = $1 AND revocada_en IS NULL', [id]);
        await this.bitacora.registrar(
          { categoria: 'SEGURIDAD', evento: 'USUARIO_DESACTIVADO', usuarioId: actor.id, detalle: { usuario: id, anterior: 'ACTIVO', nuevo: 'INACTIVO' }, ip: origen.ip },
          db,
        );
      }
      if (cambios.estado === 'ACTIVO' && u.estado === 'INACTIVO') {
        await db.query(`UPDATE usuario SET estado = 'ACTIVO', intentos_fallidos = 0, bloqueado_hasta = NULL WHERE id = $1`, [id]);
        await this.bitacora.registrar(
          { categoria: 'SEGURIDAD', evento: 'USUARIO_REACTIVADO', usuarioId: actor.id, detalle: { usuario: id, anterior: 'INACTIVO', nuevo: 'ACTIVO' }, ip: origen.ip },
          db,
        );
      }
      return { mensaje: 'Cambios guardados.' };
    }).catch(traducirDuplicado);
  }

  // F-09: asignar o quitar roles.
  async cambiarRoles(id: string, roles: Rol[], actor: UsuarioActual, origen: OrigenPeticion) {
    return this.db.transaccion({ usuarioId: actor.id, todos: true, clientes: [] }, async (db) => {
      const u = await this.leer(db, id);
      if (u.roles.includes('ADMINISTRADOR') && !roles.includes('ADMINISTRADOR')) await this.exigirOtroAdministrador(db, id);
      const { rows } = await db.query<{ tipo: string }>(
        'SELECT tipo FROM asignacion WHERE usuario_id = $1 AND vigente_hasta IS NULL', [id],
      );
      if (rows.some((a) => a.tipo === 'TITULAR') && !roles.includes('PRACTICANTE')) {
        throw new ConflictException({ mensaje: 'Es titular de empresas: reasígnalas antes de quitarle el rol Practicante.' });
      }
      if (rows.length > 0 && !roles.includes('PRACTICANTE') && !roles.includes('CONTADOR')) {
        throw new ConflictException({ mensaje: 'Tiene empresas asignadas: reasígnalas antes de quitarle ese rol.' });
      }
      await this.aplicarRoles(db, id, u.roles, roles, actor, origen);
      return { mensaje: 'Roles actualizados.' };
    });
  }

  private async aplicarRoles(db: PoolClient, id: string, antes: Rol[], despues: Rol[], actor: UsuarioActual, origen: OrigenPeticion) {
    for (const rol of despues.filter((r) => !antes.includes(r))) {
      await db.query('INSERT INTO usuario_rol (usuario_id, rol, otorgado_por) VALUES ($1, $2, $3)', [id, rol, actor.id]);
      await this.bitacora.registrar(
        { categoria: 'SEGURIDAD', evento: 'ROL_ASIGNADO', usuarioId: actor.id, detalle: { usuario: id, rol, anterior: antes, nuevo: despues }, ip: origen.ip },
        db,
      );
    }
    for (const rol of antes.filter((r) => !despues.includes(r))) {
      await db.query('DELETE FROM usuario_rol WHERE usuario_id = $1 AND rol = $2', [id, rol]);
      await this.bitacora.registrar(
        { categoria: 'SEGURIDAD', evento: 'ROL_QUITADO', usuarioId: actor.id, detalle: { usuario: id, rol, anterior: antes, nuevo: despues }, ip: origen.ip },
        db,
      );
    }
  }

  private async exigirOtroAdministrador(db: PoolClient, id: string) {
    const { rows } = await db.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM usuario_rol r JOIN usuario u ON u.id = r.usuario_id
        WHERE r.rol = 'ADMINISTRADOR' AND u.estado = 'ACTIVO' AND u.id <> $1`,
      [id],
    );
    if (rows[0].n === 0) throw new ConflictException({ mensaje: 'Debe quedar al menos un Administrador activo.' });
  }

  private async leer(db: PoolClient, id: string) {
    const { rows } = await db.query<{ id: string; nombre: string; estado: string; roles: Rol[] }>(
      `SELECT id, nombre, estado, ARRAY(SELECT rol FROM usuario_rol WHERE usuario_id = u.id) AS roles
         FROM usuario u WHERE id = $1 FOR UPDATE`,
      [id],
    );
    if (!rows[0]) throw new NotFoundException({ mensaje: 'Usuario no encontrado.' });
    return rows[0];
  }
}
