// Worker (ADR-01, ADR-03): tareas en segundo plano con la cola pg-boss dentro de PostgreSQL.
// A10: apertura automática del mes de cada empresa activa el día 1 (RF-21).
import { existsSync } from 'node:fs';
import path from 'node:path';
import PgBoss from 'pg-boss';
import { Pool } from 'pg';

const archivoEnv = path.resolve(__dirname, '..', '..', '..', '.env');
if (existsSync(archivoEnv)) process.loadEnvFile(archivoEnv);

const url = process.env.DATABASE_URL;
if (!url) throw new Error('Falta DATABASE_URL');

const COLA_APERTURA = 'abrir-periodos';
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
  const boss = new PgBoss({ connectionString: url, schema: 'pgboss', max: 3 });
  boss.on('error', (e) => console.error(`[worker] ${e.message}`));
  await boss.start();
  await boss.createQueue(COLA_APERTURA);
  // 00:05 del día 1 de cada mes, hora de Lima.
  await boss.schedule(COLA_APERTURA, '5 0 1 * *', {}, { tz: 'America/Lima' });
  await boss.work(COLA_APERTURA, async () => {
    const r = await abrirPeriodos();
    console.log(`[worker] ${r.anioMes}: ${r.creados} periodos creados`);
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
