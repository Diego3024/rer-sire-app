import { CanActivate, ExecutionContext, ForbiddenException, Injectable, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { Permiso, Rol, tienePermiso, veTodaLaCartera } from '@rer/compartido';
import { SESION } from '../config';
import { BitacoraService } from './bitacora.service';
import { DbService } from './db.service';
import { ES_PUBLICO, PERMISO, Peticion, UsuarioActual } from './peticion';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const MENSAJE_SESION = 'Tu sesión terminó. Vuelve a ingresar.';

/**
 * Control de cada petición, en el orden del A09 §5:
 * 1. autenticación, 2. rol, 3. cliente y 4. contexto de base de datos.
 * El paso 5 (validación del cuerpo) lo hace el pipe Valida.
 */
@Injectable()
export class AccesoGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly jwt: JwtService,
    private readonly db: DbService,
    private readonly bitacora: BitacoraService,
  ) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const objetivos = [ctx.getHandler(), ctx.getClass()];
    if (this.reflector.getAllAndOverride<boolean>(ES_PUBLICO, objetivos)) return true;
    const peticion = ctx.switchToHttp().getRequest<Peticion>();

    const usuario = await this.autenticar(peticion);
    peticion.usuario = usuario;

    const permiso = this.reflector.getAllAndOverride<Permiso | undefined>(PERMISO, objetivos);
    if (permiso && !tienePermiso(usuario.roles, permiso)) {
      await this.denegar(peticion, usuario, permiso, null);
      throw new ForbiddenException({ mensaje: 'No tienes permiso para esta acción.' });
    }

    const todos = veTodaLaCartera(usuario.roles);
    const clientes = todos ? [] : await this.db.clientesAsignados(usuario.id);
    const clienteId = peticion.params?.clienteId as string | undefined;
    if (clienteId !== undefined) {
      if (!UUID.test(clienteId) || (!todos && !clientes.includes(clienteId))) {
        await this.denegar(peticion, usuario, permiso ?? null, clienteId);
        throw new ForbiddenException({ mensaje: 'No tienes acceso a este cliente.' });
      }
    }
    peticion.contexto = { usuarioId: usuario.id, todos, clientes };
    return true;
  }

  private async autenticar(peticion: Peticion): Promise<UsuarioActual> {
    const [tipo, token] = (peticion.get('authorization') ?? '').split(' ');
    if (tipo !== 'Bearer' || !token) throw new UnauthorizedException({ mensaje: MENSAJE_SESION });
    let datos: { sub: string; sid: string; typ: string };
    try {
      datos = await this.jwt.verifyAsync(token);
    } catch {
      throw new UnauthorizedException({ mensaje: MENSAJE_SESION });
    }
    if (datos.typ !== 'acceso') throw new UnauthorizedException({ mensaje: MENSAJE_SESION });

    const [fila] = await this.db.query<{ id: string; nombre: string; correo: string; totp_activo: boolean; roles: Rol[] }>(
      `UPDATE sesion s SET ultimo_uso = now()
         FROM usuario u
        WHERE s.id = $1 AND s.usuario_id = $2 AND u.id = s.usuario_id
          AND s.revocada_en IS NULL AND s.expira_en > now()
          AND s.ultimo_uso > now() - make_interval(mins => $3)
          AND u.estado = 'ACTIVO'
       RETURNING u.id, u.nombre, u.correo, u.totp_activo,
                 ARRAY(SELECT rol FROM usuario_rol WHERE usuario_id = u.id ORDER BY rol) AS roles`,
      [datos.sid, datos.sub, SESION.inactividadMinutos],
    );
    if (!fila) {
      await this.cerrarSesionVencida(datos.sid, datos.sub, peticion.ip ?? null);
      throw new UnauthorizedException({ mensaje: MENSAJE_SESION });
    }
    return { id: fila.id, nombre: fila.nombre, correo: fila.correo, roles: fila.roles, sesionId: datos.sid, totpActivo: fila.totp_activo };
  }

  private async cerrarSesionVencida(sesionId: string, usuarioId: string, ip: string | null) {
    const filas = await this.db.query(
      `UPDATE sesion SET revocada_en = now()
        WHERE id = $1 AND usuario_id = $2 AND revocada_en IS NULL RETURNING id`,
      [sesionId, usuarioId],
    );
    if (filas.length) {
      await this.bitacora.registrar({ categoria: 'ACCESO', evento: 'SESION_VENCIDA', usuarioId, detalle: { sesion: sesionId }, ip });
    }
  }

  private async denegar(peticion: Peticion, usuario: UsuarioActual, permiso: Permiso | null, clienteId: string | null) {
    await this.bitacora.registrar({
      categoria: 'SEGURIDAD',
      evento: 'ACCION_DENEGADA',
      usuarioId: usuario.id,
      clienteId: clienteId && UUID.test(clienteId) ? clienteId : null,
      detalle: { ruta: `${peticion.method} ${peticion.route?.path ?? peticion.path}`, permiso, cliente_pedido: clienteId },
      ip: peticion.ip ?? null,
    });
  }
}
