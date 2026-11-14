import { BadRequestException, Inject, Injectable } from '@nestjs/common';
import { CONFIG, Config, SESION } from '../config';
import { BitacoraService } from '../comun/bitacora.service';
import { CorreoService } from '../comun/correo.service';
import { DbService } from '../comun/db.service';
import type { OrigenPeticion } from '../comun/peticion';
import { hashContrasena, sha256, tokenAleatorio, verificarContrasena } from './seguridad';

export const MENSAJE_RECUPERACION =
  'Si el correo está registrado, te enviamos un enlace para crear una nueva contraseña. Revisa tu bandeja.';

@Injectable()
export class ContrasenasService {
  constructor(
    @Inject(CONFIG) private readonly config: Config,
    private readonly db: DbService,
    private readonly correo: CorreoService,
    private readonly bitacora: BitacoraService,
  ) {}

  // F-05: enlace de un solo uso, válido 30 minutos; la respuesta es la misma exista o no el correo.
  async solicitarRecuperacion(correo: string, origen: OrigenPeticion) {
    const [u] = await this.db.query<{ id: string; nombre: string }>(
      `SELECT id, nombre FROM usuario WHERE correo = $1 AND estado = 'ACTIVO'`, [correo],
    );
    if (!u) return { mensaje: MENSAJE_RECUPERACION };

    const token = tokenAleatorio();
    await this.db.query('UPDATE recuperacion_contrasena SET usado_en = now() WHERE usuario_id = $1 AND usado_en IS NULL', [u.id]);
    await this.db.query(
      `INSERT INTO recuperacion_contrasena (usuario_id, token_hash, expira_en)
       VALUES ($1, $2, now() + make_interval(mins => $3))`,
      [u.id, sha256(token), SESION.recuperacionMinutos],
    );
    await this.bitacora.registrar({ categoria: 'ACCESO', evento: 'RECUPERACION_SOLICITADA', usuarioId: u.id, detalle: { ip: origen.ip }, ip: origen.ip });
    await this.correo.enviar({
      para: correo,
      asunto: 'Crea una nueva contraseña · RER Control',
      texto: [
        `Hola, ${u.nombre}:`,
        '',
        'Pediste crear una nueva contraseña. Abre este enlace (sirve una sola vez y vence en 30 minutos):',
        `${this.config.webUrl}/restablecer?token=${token}`,
        '',
        'Si no fuiste tú, ignora este mensaje: tu contraseña no cambia.',
      ].join('\n'),
    });
    return { mensaje: MENSAJE_RECUPERACION };
  }

  async restablecer(token: string, nueva: string, origen: OrigenPeticion) {
    const [r] = await this.db.query<{ id: string; usuario_id: string }>(
      `UPDATE recuperacion_contrasena SET usado_en = now()
        WHERE token_hash = $1 AND usado_en IS NULL AND expira_en > now()
        RETURNING id, usuario_id`,
      [sha256(token)],
    );
    if (!r) throw new BadRequestException({ mensaje: 'El enlace no es válido o ya venció. Pide uno nuevo.' });
    await this.db.query(
      `UPDATE usuario SET hash_contrasena = $2, debe_cambiar_contrasena = false, intentos_fallidos = 0, bloqueado_hasta = NULL
        WHERE id = $1`,
      [r.usuario_id, await hashContrasena(nueva)],
    );
    await this.db.query('UPDATE sesion SET revocada_en = now() WHERE usuario_id = $1 AND revocada_en IS NULL', [r.usuario_id]);
    await this.bitacora.registrar({ categoria: 'ACCESO', evento: 'CONTRASENA_CAMBIADA', usuarioId: r.usuario_id, detalle: { motivo: 'RECUPERACION' }, ip: origen.ip });
    return { mensaje: 'Listo. Ya puedes ingresar con tu nueva contraseña.' };
  }

  // F-06: pide la contraseña actual y cierra las demás sesiones.
  async cambiar(usuarioId: string, sesionActual: string, actual: string, nueva: string, origen: OrigenPeticion) {
    const [u] = await this.db.query<{ hash_contrasena: string }>('SELECT hash_contrasena FROM usuario WHERE id = $1', [usuarioId]);
    if (!(await verificarContrasena(u.hash_contrasena, actual))) {
      throw new BadRequestException({ mensaje: 'La contraseña actual no es correcta.', errores: [{ campo: 'actual', mensaje: 'No es correcta' }] });
    }
    if (actual === nueva) throw new BadRequestException({ mensaje: 'La nueva contraseña debe ser distinta de la actual.' });
    await this.db.query('UPDATE usuario SET hash_contrasena = $2 WHERE id = $1', [usuarioId, await hashContrasena(nueva)]);
    await this.db.query(
      'UPDATE sesion SET revocada_en = now() WHERE usuario_id = $1 AND id <> $2 AND revocada_en IS NULL',
      [usuarioId, sesionActual],
    );
    await this.bitacora.registrar({ categoria: 'ACCESO', evento: 'CONTRASENA_CAMBIADA', usuarioId, detalle: { motivo: 'CAMBIO' }, ip: origen.ip });
    return { mensaje: 'Contraseña cambiada. Cerramos tus otras sesiones abiertas.' };
  }
}
