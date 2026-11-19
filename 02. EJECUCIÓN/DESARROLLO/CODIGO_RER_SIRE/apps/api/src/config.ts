import { existsSync } from 'node:fs';
import path from 'node:path';

const archivoEnv = path.resolve(__dirname, '..', '..', '..', '.env');
if (process.env.NODE_ENV !== 'test' && existsSync(archivoEnv)) process.loadEnvFile(archivoEnv);

function obligatorio(nombre: string): string {
  const valor = process.env[nombre];
  if (!valor) throw new Error(`Falta la variable de entorno ${nombre}`);
  return valor;
}

export function leerConfig() {
  const claveMaestra = Buffer.from(obligatorio('CLAVE_MAESTRA'), 'base64');
  if (claveMaestra.length !== 32) throw new Error('CLAVE_MAESTRA debe tener 32 bytes en base64');
  const jwtSecreto = obligatorio('JWT_SECRETO');
  if (jwtSecreto.length < 32) throw new Error('JWT_SECRETO debe tener al menos 32 caracteres');
  return {
    databaseUrl: obligatorio('DATABASE_URL'),
    jwtSecreto,
    claveMaestra,
    // En la nube, Render asigna PORT y la API escucha en todas las interfaces (API_HOST=0.0.0.0).
    puerto: Number(process.env.PORT ?? process.env.API_PUERTO ?? 3100),
    host: process.env.API_HOST ?? '127.0.0.1',
    webUrl: process.env.WEB_URL ?? 'http://localhost:5180',
    cookieSegura: process.env.COOKIE_SEGURA !== 'false',
    limiteIngresosPorMinuto: Number(process.env.LIMITE_INGRESOS_POR_MINUTO ?? 10),
    // SMTP_HOST=desactivado: no se envían correos (despliegue de demostración sin servidor de correo).
    smtpHost: process.env.SMTP_HOST ?? '127.0.0.1',
    smtpPuerto: Number(process.env.SMTP_PUERTO ?? 1030),
    remitente: process.env.CORREO_REMITENTE ?? 'RER Control <no-responder@estudioabc.test>',
  };
}

export type Config = ReturnType<typeof leerConfig>;
export const CONFIG = Symbol('CONFIG');

/** Reglas de sesión del A09 §3. */
export const SESION = {
  accesoMinutos: 15,
  inactividadMinutos: 30,
  duracionHoras: 12,
  parcialMinutos: 10,
  intentosMaximos: 5,
  bloqueoMinutos: 15,
  recuperacionMinutos: 30,
  cookie: 'rer_refresco',
};
