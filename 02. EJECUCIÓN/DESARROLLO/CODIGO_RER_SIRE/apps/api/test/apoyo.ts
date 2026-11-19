import 'reflect-metadata';
import { INestApplication } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { Rol } from '@rer/compartido';
import argon2 from 'argon2';
import { randomInt, randomUUID } from 'node:crypto';
import { authenticator } from 'otplib';
import { Client } from 'pg';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { configurar } from '../src/aplicacion';
import { cifrar } from '../src/comun/cifrado.service';
import { CorreoService, Mensaje } from '../src/comun/correo.service';
import { ColaService } from '../src/ingesta/cola.service';

export const CLAVE = 'Prueba.Segura-2026';
let hashClave: Promise<string> | null = null;

export const correos: Mensaje[] = [];
export const encolados: string[] = [];

export async function crearApp(): Promise<INestApplication> {
  const modulo = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(CorreoService)
    .useValue({ enviar: async (m: Mensaje) => void correos.push(m) })
    .overrideProvider(ColaService)
    .useValue({ encolarDescarga: async (id: string) => void encolados.push(id) })
    .compile();
  const app = modulo.createNestApplication<NestExpressApplication>({ logger: ['error'] });
  configurar(app);
  await app.init();
  return app;
}

/** Conexión directa a la base de pruebas con el rol de migraciones (sin RLS) para preparar datos. */
export async function sql<T = any>(texto: string, params: unknown[] = []): Promise<T[]> {
  const c = new Client({ connectionString: process.env.TEST_MIGRACION_URL });
  await c.connect();
  try {
    return (await c.query(texto, params)).rows;
  } finally {
    await c.end();
  }
}

export interface UsuarioPrueba {
  id: string;
  correo: string;
  secreto?: string;
}

export async function crearUsuario(roles: Rol[], opciones: { totp?: boolean; temporal?: boolean } = {}): Promise<UsuarioPrueba> {
  hashClave ??= argon2.hash(CLAVE, { type: argon2.argon2id });
  const correo = `u${randomUUID().slice(0, 8)}@prueba.test`;
  const totp = opciones.totp ?? (roles.includes('CONTADOR') || roles.includes('ADMINISTRADOR'));
  const secreto = totp ? authenticator.generateSecret(20) : undefined;
  const clave = Buffer.from(process.env.CLAVE_MAESTRA!, 'base64');
  const [u] = await sql<{ id: string }>(
    `INSERT INTO usuario (nombre, correo, hash_contrasena, debe_cambiar_contrasena, totp_secreto_cifrado, totp_activo)
     VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
    [`Usuario ${roles.join('-')}`, correo, await hashClave, opciones.temporal ?? false,
     secreto ? cifrar(Buffer.from(secreto), clave) : null, !!secreto],
  );
  for (const rol of roles) await sql('INSERT INTO usuario_rol (usuario_id, rol) VALUES ($1, $2)', [u.id, rol]);
  return { id: u.id, correo, secreto };
}

export function codigo(u: UsuarioPrueba): string {
  return authenticator.generate(u.secreto!);
}

/** Ingreso completo (contraseña y, si corresponde, código). Devuelve el agente con la cookie y el token. */
export async function ingresar(app: INestApplication, u: UsuarioPrueba) {
  const agente = request.agent(app.getHttpServer());
  let r = await agente.post('/api/sesiones').send({ correo: u.correo, contrasena: CLAVE });
  if (r.body.paso === 'SEGUNDO_FACTOR') {
    r = await agente.post('/api/sesiones/segundo-factor').send({ tokenParcial: r.body.tokenParcial, codigo: codigo(u) });
  }
  if (r.body.paso !== 'LISTO') throw new Error(`Ingreso incompleto: ${JSON.stringify(r.body)}`);
  const token: string = r.body.tokenAcceso;
  const cookie = ([] as string[]).concat(r.headers['set-cookie'] ?? []).find((c) => c.startsWith('rer_refresco='))!.split(';')[0];
  const con = (metodo: 'get' | 'post' | 'put' | 'patch' | 'delete', ruta: string) =>
    agente[metodo](ruta).set('Authorization', `Bearer ${token}`);
  return { agente, token, con, cookie, cuenta: r.body.cuenta };
}

const PESOS = [5, 4, 3, 2, 7, 6, 5, 4, 3, 2];
export function rucAleatorio(): string {
  const base = `20${Array.from({ length: 8 }, () => randomInt(10)).join('')}`;
  const suma = PESOS.reduce((a, p, i) => a + Number(base[i]) * p, 0);
  let dv = 11 - (suma % 11);
  if (dv === 10) dv = 0;
  if (dv === 11) dv = 1;
  return `${base}${dv}`;
}

export async function crearEmpresa(creadoPor: string, titular?: string): Promise<{ id: string; ruc: string }> {
  const ruc = rucAleatorio();
  const [c] = await sql<{ id: string }>(
    `INSERT INTO cliente (ruc, razon_social, creado_por) VALUES ($1, $2, $3) RETURNING id`,
    [ruc, `EMPRESA ${ruc} S.A.C.`, creadoPor],
  );
  if (titular) {
    await sql(`INSERT INTO asignacion (cliente_id, usuario_id, tipo, motivo, asignado_por) VALUES ($1, $2, 'TITULAR', 'Prueba', $3)`, [c.id, titular, creadoPor]);
  }
  return { id: c.id, ruc };
}

export async function eventos(usuarioId: string, evento: string) {
  return sql('SELECT * FROM bitacora WHERE usuario_id = $1 AND evento = $2 ORDER BY id', [usuarioId, evento]);
}

/**
 * CAR como lo arma SUNAT (RUC del emisor + tipo + serie + número; el courier empieza con el RUC propio).
 * Las pruebas escriben un CAR corto de referencia y aquí se reemplaza por el real, que el lector exige.
 */
export function conCar(registro: 'COMPRA' | 'VENTA', rucPropio: string, v: Record<string, string>): Record<string, string> {
  const tipo = v['Tipo CP/Doc.'] ?? '';
  const serieLeida = (v['Serie del CDP'] ?? '').toUpperCase();
  const serie = /^\d{1,3}$/.test(serieLeida) && !['50', '51', '52', '53', '54'].includes(tipo) ? serieLeida.padStart(4, '0') : serieLeida;
  const numero = (v['Nro CP o Doc. Nro Inicial (Rango)'] ?? '').padStart(10, '0');
  const emisor = registro === 'COMPRA' ? v['Nro Doc Identidad'] ?? '' : rucPropio;
  const car = tipo === '53' ? `${rucPropio}53${serie}${numero}` : `${emisor}${tipo}${serie.padStart(4, '0')}${numero}`;
  return { ...v, 'CAR SUNAT': car };
}
