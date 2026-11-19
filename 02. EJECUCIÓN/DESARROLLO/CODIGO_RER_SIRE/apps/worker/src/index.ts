// Worker (ADR-01, ADR-03): tareas en segundo plano con la cola pg-boss dentro de PostgreSQL.
// A10: apertura automática del mes de cada empresa activa el día 1 (RF-21).
// A12: descarga de la propuesta de SIRE por API.
import { existsSync } from 'node:fs';
import path from 'node:path';
import PgBoss from 'pg-boss';
import { Pool } from 'pg';
import { descargarSire, probarSire } from './descarga';
import { SireCliente } from './sire-cliente';

const archivoEnv = path.resolve(__dirname, '..', '..', '..', '.env');
if (existsSync(archivoEnv)) process.loadEnvFile(archivoEnv);

const url = process.env.WORKER_DATABASE_URL;
if (!url) throw new Error('Falta WORKER_DATABASE_URL');
const claveMaestra = Buffer.from(process.env.CLAVE_MAESTRA ?? '', 'base64');
if (claveMaestra.length !== 32) throw new Error('CLAVE_MAESTRA debe tener 32 bytes en base64');

const COLA_APERTURA = 'abrir-periodos';
const COLA_DESCARGA_SIRE = 'descargar-sire';
const COLA_PRUEBA_SIRE = 'probar-sire';
const pool = new Pool({ connectionString: url, max: 2 });

/** Abre el mes que corresponde a la fecha de Lima, como proceso del sistema (sin usuario). Es idempotente. */
export async function abrirPeriodos(fecha = new Date()): Promise<{ anioMes: string; creados: number }> {
  const hoyLima = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Lima' }).format(fecha);
  const db = await pool.connect();
  try {
    await db.query('BEGIN');
    await db.query(`SELECT set_config('app.alcance', 'TODOS', true), set_config('app.usuario_id', '', true)`);
    const { rows } = await db.query<{ anio_mes: string; creados: number }>(
      `SELECT periodo_a_abrir($1::date) AS anio_mes, crear_periodos_del_mes(periodo_a_abrir($1::date)) AS creados`,
      [hoyLima],
    );
    await db.query('COMMIT');
    return { anioMes: rows[0].anio_mes, creados: rows[0].creados };
  } catch (e) {
    await db.query('ROLLBACK');
    throw e;
  } finally {
    db.release();
  }
}

async function iniciar() {
  // La cola es de rer_app (la API también encola): el worker la usa con ese rol para no dejar tablas a su nombre.
  const urlCola = new URL(url as string);
  urlCola.searchParams.set('options', '-c role=rer_app');
  const boss = new PgBoss({ connectionString: urlCola.toString(), schema: 'pgboss', max: 3 });
  boss.on('error', (e) => console.error(`[worker] ${e.message}`));
  await boss.start();
  await boss.createQueue(COLA_APERTURA);
  // 00:05 del día 1 de cada mes, hora de Lima.
  await boss.schedule(COLA_APERTURA, '5 0 1 * *', {}, { tz: 'America/Lima' });
  await boss.work(COLA_APERTURA, async () => {
    const r = await abrirPeriodos();
    console.log(`[worker] ${r.anioMes}: ${r.creados} periodos creados`);
  });

  // A12: descarga de la propuesta de SIRE por API.
  const sire = new SireCliente({
    apiUrl: process.env.SUNAT_SIRE_API_URL ?? 'https://api-sire.sunat.gob.pe',
    tokenUrl: process.env.SUNAT_SIRE_TOKEN_URL ?? 'https://api-seguridad.sunat.gob.pe/v1/clientessol',
    permitirLocal: process.env.SUNAT_PERMITIR_LOCAL === 'true',
  });
  await boss.createQueue(COLA_DESCARGA_SIRE);
  await boss.work<{ loteId: string }>(COLA_DESCARGA_SIRE, { batchSize: 1 }, async ([trabajo]) => {
    await descargarSire(pool, claveMaestra, sire, trabajo.data.loteId);
    console.log(`[worker] descarga SIRE del lote ${trabajo.data.loteId} terminada`);
  });
  await boss.createQueue(COLA_PRUEBA_SIRE);
  await boss.work<{ clienteId: string; usuarioId: string }>(COLA_PRUEBA_SIRE, { batchSize: 1, pollingIntervalSeconds: 1 }, async ([trabajo]) => {
    const r = await probarSire(pool, claveMaestra, sire, trabajo.data.clienteId, trabajo.data.usuarioId);
    console.log(`[worker] prueba de conexión SIRE: ${r.ok ? 'correcta' : 'con observaciones'}`);
    return r;
  });

  // Si el servidor estuvo apagado el día 1, el mes se abre al arrancar.
  const r = await abrirPeriodos();
  console.log(`[worker] listo. Revisión al iniciar: ${r.anioMes}, ${r.creados} periodos creados`);

  const detener = async () => {
    await boss.stop({ graceful: true });
    await pool.end();
    process.exit(0);
  };
  process.on('SIGINT', detener);
  process.on('SIGTERM', detener);
}

if (require.main === module) {
  iniciar().catch((e) => {
    console.error(`[worker] ${e.message}`);
    process.exit(1);
  });
}
