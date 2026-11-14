import argon2 from 'argon2';
import { authenticator } from 'otplib';
import { createHash, randomBytes, randomInt } from 'node:crypto';
import QRCode from 'qrcode';

const OPCIONES_ARGON2 = { type: argon2.argon2id, memoryCost: 19456, timeCost: 2, parallelism: 1 } as const;
let hashFicticio: Promise<string> | null = null;

export function hashContrasena(contrasena: string): Promise<string> {
  return argon2.hash(contrasena, OPCIONES_ARGON2);
}

/** Si el correo no existe se verifica contra un hash ficticio, para que el tiempo de respuesta no lo delate. */
export async function verificarContrasena(hash: string | null, contrasena: string): Promise<boolean> {
  if (!hash) {
    hashFicticio ??= argon2.hash('contrasena-ficticia-para-tiempo', OPCIONES_ARGON2);
    await argon2.verify(await hashFicticio, contrasena).catch(() => false);
    return false;
  }
  return argon2.verify(hash, contrasena).catch(() => false);
}

export function sha256(texto: string): string {
  return createHash('sha256').update(texto).digest('hex');
}

export function tokenAleatorio(bytes = 32): string {
  return randomBytes(bytes).toString('base64url');
}

const ALFABETO = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKMNPQRSTUVWXYZ23456789';

/** Contraseña temporal legible: tres grupos de cuatro caracteres sin letras ambiguas. */
export function contrasenaTemporal(): string {
  const grupo = () => Array.from({ length: 4 }, () => ALFABETO[randomInt(ALFABETO.length)]).join('');
  return `${grupo()}-${grupo()}-${grupo()}`;
}

authenticator.options = { window: 1, step: 30, digits: 6 };

export function nuevoSecretoTotp(): string {
  return authenticator.generateSecret(20);
}

export function verificarCodigoTotp(secreto: string, codigo: string): boolean {
  try {
    return authenticator.verify({ token: codigo, secret: secreto });
  } catch {
    return false;
  }
}

export async function qrTotp(correo: string, secreto: string): Promise<string> {
  return QRCode.toDataURL(authenticator.keyuri(correo, 'RER Control · Estudio ABC', secreto), { margin: 1, width: 220 });
}
