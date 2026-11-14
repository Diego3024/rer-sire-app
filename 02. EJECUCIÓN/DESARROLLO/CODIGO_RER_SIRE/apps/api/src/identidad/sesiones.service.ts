import { BadRequestException, ForbiddenException, HttpException, HttpStatus, Inject, Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { exigeSegundoFactor, permisosDe, Rol } from '@rer/compartido';
import type { Response } from 'express';
import { CONFIG, Config, SESION } from '../config';
import { BitacoraService } from '../comun/bitacora.service';
import { CifradoService } from '../comun/cifrado.service';
import { DbService } from '../comun/db.service';
import type { OrigenPeticion } from '../comun/peticion';
import {
  hashContrasena, nuevoSecretoTotp, qrTotp, sha256, tokenAleatorio, verificarCodigoTotp, verificarContrasena,
} from './seguridad';

export type Paso = 'CAMBIAR_CONTRASENA' | 'ACTIVAR_SEGUNDO_FACTOR' | 'SEGUNDO_FACTOR';

export type RespuestaIngreso =
  | { paso: Paso; tokenParcial: string }
  | { paso: 'LISTO'; tokenAcceso: string; cuenta: Cuenta };

export interface Cuenta {
  id: string;
  nombre: string;
  correo: string;
  roles: Rol[];
  permisos: string[];
  totpActivo: boolean;
  exigeSegundoFactor: boolean;
}

interface FilaUsuario {
  id: string;
  nombre: string;
  correo: string;
  hash_contrasena: string;
  debe_cambiar_contrasena: boolean;
  totp_secreto_cifrado: Buffer | null;
  totp_activo: boolean;
  intentos_fallidos: number;
  bloqueado_hasta: Date | null;
  estado: string;
  roles: Rol[];
}

const MENSAJE_INCORRECTO = 'Correo o contraseña incorrectos.';
const SELECT_USUARIO = `SELECT u.*, ARRAY(SELECT rol FROM usuario_rol WHERE usuario_id = u.id ORDER BY rol) AS roles FROM usuario u`;

@Injectable()
export class SesionesService {
  constructor(
    @Inject(CONFIG) private readonly config: Config,
    private readonly db: DbService,
    private readonly jwt: JwtService,
    private readonly bitacora: BitacoraService,
    private readonly cifrado: CifradoService,
  ) {}

  // F-01, F-03: ingreso con correo y contraseña y bloqueo por intentos fallidos.
  async ingresar(correo: string, contrasena: string, origen: OrigenPeticion, res: Response): Promise<RespuestaIngreso> {
    const [u] = await this.db.query<FilaUsuario>(`${SELECT_USUARIO} WHERE u.correo = $1`, [correo]);
    const valida = await verificarContrasena(u?.hash_contrasena ?? null, contrasena);
    const fallo = (resultado: string, usuarioId: string | null = null) =>
      this.bitacora.registrar({
        categoria: 'ACCESO', evento: 'LOGIN_FALLIDO', usuarioId,
        detalle: { correo, ip: origen.ip, agente: origen.agente, resultado }, ip: origen.ip,
      });

    if (!u || u.estado !== 'ACTIVO') {
      await fallo(u ? 'USUARIO_INACTIVO' : 'CORREO_NO_REGISTRADO', u?.id ?? null);
      throw new UnauthorizedException({ mensaje: MENSAJE_INCORRECTO });
    }
    this.verificarBloqueo(u);
    if (!valida) {
      await this.sumarIntentoFallido(u, origen);
      await fallo('CONTRASENA_INCORRECTA', u.id);
      throw new UnauthorizedException({ mensaje: MENSAJE_INCORRECTO });
    }
    await this.db.query('UPDATE usuario SET intentos_fallidos = 0, bloqueado_hasta = NULL WHERE id = $1', [u.id]);
    if (u.debe_cambiar_contrasena) return this.parcial(u.id, 'CAMBIAR_CONTRASENA');
    return this.continuar(u, origen, res);
  }

  // F-04: la contraseña temporal obliga a crear una nueva antes de continuar.
  async primeraContrasena(tokenParcial: string, nueva: string, origen: OrigenPeticion, res: Response): Promise<RespuestaIngreso> {
    const u = await this.usuarioDelParcial(tokenParcial, ['CAMBIAR_CONTRASENA']);
    if (await verificarContrasena(u.hash_contrasena, nueva)) {
      throw new BadRequestException({ mensaje: 'La nueva contraseña debe ser distinta de la temporal.' });
    }
    await this.db.query('UPDATE usuario SET hash_contrasena = $2, debe_cambiar_contrasena = false WHERE id = $1', [u.id, await hashContrasena(nueva)]);
    await this.bitacora.registrar({ categoria: 'ACCESO', evento: 'CONTRASENA_CAMBIADA', usuarioId: u.id, detalle: { motivo: 'PRIMER_INGRESO' }, ip: origen.ip });
    return this.continuar({ ...u, debe_cambiar_contrasena: false }, origen, res);
  }

  // F-02: Contador y Administrador activan el código de verificación antes de su primer ingreso.
  async iniciarActivacionEnIngreso(tokenParcial: string) {
    const u = await this.usuarioDelParcial(tokenParcial, ['ACTIVAR_SEGUNDO_FACTOR']);
    return this.prepararSegundoFactor(u.id, u.correo);
  }

  async prepararSegundoFactor(usuarioId: string, correo: string) {
    const secreto = nuevoSecretoTotp();
    await this.db.query('UPDATE usuario SET totp_secreto_cifrado = $2 WHERE id = $1 AND NOT totp_activo', [
      usuarioId, this.cifrado.cifrarConClaveMaestra(secreto),
    ]);
    return { qr: await qrTotp(correo, secreto), secreto };
  }

  async verificarSegundoFactor(tokenParcial: string, codigo: string, origen: OrigenPeticion, res: Response): Promise<RespuestaIngreso> {
    const u = await this.usuarioDelParcial(tokenParcial, ['SEGUNDO_FACTOR', 'ACTIVAR_SEGUNDO_FACTOR']);
    this.verificarBloqueo(u);
    if (!u.totp_secreto_cifrado) throw new BadRequestException({ mensaje: 'Primero escanea el código QR.' });
    const secreto = this.cifrado.descifrarConClaveMaestra(u.totp_secreto_cifrado);
    if (!verificarCodigoTotp(secreto, codigo)) {
      await this.sumarIntentoFallido(u, origen);
      await this.bitacora.registrar({ categoria: 'ACCESO', evento: 'SEGUNDO_FACTOR_FALLIDO', usuarioId: u.id, detalle: { ip: origen.ip }, ip: origen.ip });
      throw new UnauthorizedException({ mensaje: 'El código de verificación no es correcto.' });
    }
    await this.db.query('UPDATE usuario SET intentos_fallidos = 0, bloqueado_hasta = NULL WHERE id = $1', [u.id]);
    if (!u.totp_activo) await this.activarSegundoFactor(u.id, origen);
    return this.crearSesion(u, origen, res);
  }

  async confirmarSegundoFactor(usuarioId: string, codigo: string, origen: OrigenPeticion) {
    const [u] = await this.db.query<FilaUsuario>(`${SELECT_USUARIO} WHERE u.id = $1`, [usuarioId]);
    if (u.totp_activo) throw new BadRequestException({ mensaje: 'El código de verificación ya está activo.' });
    if (!u.totp_secreto_cifrado) throw new BadRequestException({ mensaje: 'Primero escanea el código QR.' });
    if (!verificarCodigoTotp(this.cifrado.descifrarConClaveMaestra(u.totp_secreto_cifrado), codigo)) {
      await this.bitacora.registrar({ categoria: 'ACCESO', evento: 'SEGUNDO_FACTOR_FALLIDO', usuarioId, detalle: { ip: origen.ip }, ip: origen.ip });
      throw new BadRequestException({ mensaje: 'El código de verificación no es correcto.' });
    }
    await this.activarSegundoFactor(usuarioId, origen);
  }

  /** Segundo factor de la persona que ya inició sesión, para operaciones sensibles (credenciales SIRE). */
  async exigirCodigo(usuarioId: string, codigo: string, origen: OrigenPeticion) {
    const [u] = await this.db.query<FilaUsuario>(`${SELECT_USUARIO} WHERE u.id = $1`, [usuarioId]);
    const valido = u.totp_activo && u.totp_secreto_cifrado
      && verificarCodigoTotp(this.cifrado.descifrarConClaveMaestra(u.totp_secreto_cifrado), codigo);
    if (!valido) {
      await this.bitacora.registrar({ categoria: 'ACCESO', evento: 'SEGUNDO_FACTOR_FALLIDO', usuarioId, detalle: { ip: origen.ip }, ip: origen.ip });
      throw new ForbiddenException({ mensaje: 'El código de verificación no es correcto.' });
    }
  }

  // Token de refresco rotativo: si se presenta uno ya usado, se cierran todas las sesiones (A09 §3).
  async refrescar(cookie: string | undefined, origen: OrigenPeticion, res: Response) {
    const [sesionId, secreto] = (cookie ?? '').split('.');
    if (!sesionId || !secreto || !/^[0-9a-f-]{36}$/.test(sesionId)) throw new UnauthorizedException({ mensaje: 'Tu sesión terminó. Vuelve a ingresar.' });
    const [s] = await this.db.query<{
      id: string; usuario_id: string; refresco_hash: string; revocada_en: Date | null; vigente: boolean; estado: string;
    }>(
      `SELECT s.id, s.usuario_id, s.refresco_hash, s.revocada_en, u.estado,
              (s.expira_en > now() AND s.ultimo_uso > now() - make_interval(mins => $2)) AS vigente
         FROM sesion s JOIN usuario u ON u.id = s.usuario_id WHERE s.id = $1`,
      [sesionId, SESION.inactividadMinutos],
    );
    const terminar = () => {
      this.borrarCookie(res);
      return new UnauthorizedException({ mensaje: 'Tu sesión terminó. Vuelve a ingresar.' });
    };
    if (!s) throw terminar();
    if (s.refresco_hash !== sha256(secreto)) {
      await this.db.query('UPDATE sesion SET revocada_en = now() WHERE usuario_id = $1 AND revocada_en IS NULL', [s.usuario_id]);
      await this.bitacora.registrar({ categoria: 'SEGURIDAD', evento: 'REFRESCO_REUTILIZADO', usuarioId: s.usuario_id, detalle: { sesion: s.id }, ip: origen.ip });
      throw terminar();
    }
    if (s.revocada_en) throw terminar();
    if (!s.vigente || s.estado !== 'ACTIVO') {
      await this.db.query('UPDATE sesion SET revocada_en = now() WHERE id = $1', [s.id]);
      await this.bitacora.registrar({ categoria: 'ACCESO', evento: 'SESION_VENCIDA', usuarioId: s.usuario_id, detalle: { sesion: s.id }, ip: origen.ip });
      throw terminar();
    }
    const nuevo = tokenAleatorio();
    await this.db.query('UPDATE sesion SET refresco_hash = $2, ultimo_uso = now() WHERE id = $1', [s.id, sha256(nuevo)]);
    this.ponerCookie(res, s.id, nuevo);
    return { tokenAcceso: await this.firmarAcceso(s.usuario_id, s.id), cuenta: await this.cuenta(s.usuario_id) };
  }

  async cerrar(usuarioId: string, sesionId: string, origen: OrigenPeticion, res: Response) {
    await this.db.query('UPDATE sesion SET revocada_en = now() WHERE id = $1 AND revocada_en IS NULL', [sesionId]);
    await this.bitacora.registrar({ categoria: 'ACCESO', evento: 'SESION_CERRADA', usuarioId, detalle: { sesion: sesionId }, ip: origen.ip });
    this.borrarCookie(res);
  }

  async cuenta(usuarioId: string): Promise<Cuenta> {
    const [u] = await this.db.query<FilaUsuario>(`${SELECT_USUARIO} WHERE u.id = $1`, [usuarioId]);
    return {
      id: u.id, nombre: u.nombre, correo: u.correo, roles: u.roles, permisos: permisosDe(u.roles),
      totpActivo: u.totp_activo, exigeSegundoFactor: exigeSegundoFactor(u.roles),
    };
  }

  private async continuar(u: FilaUsuario, origen: OrigenPeticion, res: Response): Promise<RespuestaIngreso> {
    if (u.totp_activo) return this.parcial(u.id, 'SEGUNDO_FACTOR');
    if (exigeSegundoFactor(u.roles)) return this.parcial(u.id, 'ACTIVAR_SEGUNDO_FACTOR');
    return this.crearSesion(u, origen, res);
  }

  private async crearSesion(u: FilaUsuario, origen: OrigenPeticion, res: Response): Promise<RespuestaIngreso> {
    const secreto = tokenAleatorio();
    const [s] = await this.db.query<{ id: string }>(
      `INSERT INTO sesion (usuario_id, refresco_hash, expira_en, ip, agente)
       VALUES ($1, $2, now() + make_interval(hours => $3), $4, $5) RETURNING id`,
      [u.id, sha256(secreto), SESION.duracionHoras, origen.ip, origen.agente],
    );
    await this.db.query('UPDATE usuario SET ultimo_ingreso = now() WHERE id = $1', [u.id]);
    await this.bitacora.registrar({
      categoria: 'ACCESO', evento: 'LOGIN_CORRECTO', usuarioId: u.id,
      detalle: { correo: u.correo, ip: origen.ip, agente: origen.agente, resultado: 'CORRECTO' }, ip: origen.ip,
    });
    this.ponerCookie(res, s.id, secreto);
    return { paso: 'LISTO', tokenAcceso: await this.firmarAcceso(u.id, s.id), cuenta: await this.cuenta(u.id) };
  }

  private async activarSegundoFactor(usuarioId: string, origen: OrigenPeticion) {
    await this.db.query('UPDATE usuario SET totp_activo = true WHERE id = $1', [usuarioId]);
    await this.bitacora.registrar({ categoria: 'ACCESO', evento: 'SEGUNDO_FACTOR_ACTIVADO', usuarioId, detalle: { ip: origen.ip }, ip: origen.ip });
  }

  private verificarBloqueo(u: FilaUsuario) {
    if (u.bloqueado_hasta && u.bloqueado_hasta > new Date()) {
      const hora = u.bloqueado_hasta.toLocaleTimeString('es-PE', { hour: '2-digit', minute: '2-digit', timeZone: 'America/Lima' });
      throw new HttpException(
        { mensaje: `Tu cuenta está bloqueada por varios intentos fallidos. Vuelve a intentarlo después de las ${hora}.` },
        HttpStatus.LOCKED,
      );
    }
  }

  private async sumarIntentoFallido(u: FilaUsuario, origen: OrigenPeticion) {
    const [r] = await this.db.query<{ bloqueado_hasta: Date | null }>(
      `UPDATE usuario
          SET intentos_fallidos = CASE WHEN intentos_fallidos + 1 >= $2 THEN 0 ELSE intentos_fallidos + 1 END,
              bloqueado_hasta  = CASE WHEN intentos_fallidos + 1 >= $2 THEN now() + make_interval(mins => $3) ELSE bloqueado_hasta END
        WHERE id = $1 RETURNING bloqueado_hasta`,
      [u.id, SESION.intentosMaximos, SESION.bloqueoMinutos],
    );
    if (r.bloqueado_hasta && r.bloqueado_hasta > new Date()) {
      await this.bitacora.registrar({
        categoria: 'SEGURIDAD', evento: 'CUENTA_BLOQUEADA', usuarioId: u.id,
        detalle: { motivo: `${SESION.intentosMaximos} intentos fallidos`, hasta: r.bloqueado_hasta.toISOString() }, ip: origen.ip,
      });
    }
  }

  private async parcial(usuarioId: string, paso: Paso): Promise<RespuestaIngreso> {
    const tokenParcial = await this.jwt.signAsync({ sub: usuarioId, typ: 'parcial', paso }, { expiresIn: `${SESION.parcialMinutos}m` });
    return { paso, tokenParcial };
  }

  private async usuarioDelParcial(token: string, pasos: Paso[]): Promise<FilaUsuario> {
    let datos: { sub: string; typ: string; paso: Paso };
    try {
      datos = await this.jwt.verifyAsync(token);
    } catch {
      throw new UnauthorizedException({ mensaje: 'El ingreso tardó demasiado. Vuelve a ingresar.' });
    }
    if (datos.typ !== 'parcial' || !pasos.includes(datos.paso)) throw new UnauthorizedException({ mensaje: 'Vuelve a ingresar.' });
    const [u] = await this.db.query<FilaUsuario>(`${SELECT_USUARIO} WHERE u.id = $1`, [datos.sub]);
    if (!u || u.estado !== 'ACTIVO') throw new UnauthorizedException({ mensaje: MENSAJE_INCORRECTO });
    return u;
  }

  private firmarAcceso(usuarioId: string, sesionId: string) {
    return this.jwt.signAsync({ sub: usuarioId, sid: sesionId, typ: 'acceso' }, { expiresIn: `${SESION.accesoMinutos}m` });
  }

  private ponerCookie(res: Response, sesionId: string, secreto: string) {
    res.cookie(SESION.cookie, `${sesionId}.${secreto}`, {
      httpOnly: true, secure: this.config.cookieSegura, sameSite: 'strict',
      path: '/api/sesiones', maxAge: SESION.duracionHoras * 3600_000,
    });
  }

  private borrarCookie(res: Response) {
    res.clearCookie(SESION.cookie, { httpOnly: true, secure: this.config.cookieSegura, sameSite: 'strict', path: '/api/sesiones' });
  }
}
