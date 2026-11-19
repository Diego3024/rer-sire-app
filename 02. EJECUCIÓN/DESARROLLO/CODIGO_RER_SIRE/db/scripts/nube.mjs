// Arranque en la nube (A27): Render + Neon. Con la cadena del dueño de la base (MIGRACION_URL):
// 1. crea o actualiza los roles rer_app y rer_worker (sin BYPASSRLS), 2. aplica las migraciones,
// 3. siembra los datos de demostración solo si la base está vacía y 4. levanta el worker y la API
// con sus propios roles. La cadena del dueño no pasa a esos procesos.
import { spawn } from 'node:child_process';
import path from 'node:path';
import pg from 'pg';
import { migrar } from './migrar.mjs';
import { sembrar } from './semilla.mjs';
import { raiz } from './entorno.mjs';

function obligatoria(nombre) {
  const valor = process.env[nombre];
  if (!valor) throw new Error(`Falta la variable ${nombre}`);
  return valor;
}

/**
 * La cadena se usa tal como la copia Neon, con o sin pooler: siempre se va a la conexión directa
 * (pg-boss y las migraciones necesitan una sesión propia), con SSL y sin channel_binding.
 */
function directa(texto) {
  const u = new URL(texto);
  u.hostname = u.hostname.replace('-pooler.', '.');
  if (!u.searchParams.has('sslmode')) u.searchParams.set('sslmode', 'require');
  u.searchParams.delete('channel_binding');
  return u;
}

const urlDueno = directa(obligatoria('MIGRACION_URL').trim()).toString();
const claves = { rer_app: obligatoria('RER_APP_CLAVE'), rer_worker: obligatoria('RER_WORKER_CLAVE') };

/** Misma base y servidor que el dueño, otro usuario. */
function urlDe(usuario, clave) {
  const u = directa(urlDueno);
  u.username = usuario;
  u.password = clave;
  return u.toString();
}

async function prepararRoles() {
  const db = new pg.Client({ connectionString: urlDueno });
  await db.connect();
  try {
    const base = (await db.query('SELECT current_database() AS b')).rows[0].b;
    for (const [rol, clave] of Object.entries(claves)) {
      const existe = (await db.query('SELECT 1 FROM pg_roles WHERE rolname = $1', [rol])).rowCount;
      const literal = (await db.query('SELECT quote_literal($1) AS q', [clave])).rows[0].q;
      await db.query(existe
        ? `ALTER ROLE ${rol} LOGIN PASSWORD ${literal}`
        : `CREATE ROLE ${rol} LOGIN PASSWORD ${literal} NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS`);
    }
    await db.query('GRANT rer_app TO rer_worker');
    await db.query(`GRANT CONNECT ON DATABASE "${base}" TO rer_app, rer_worker`);
    await db.query('GRANT USAGE ON SCHEMA public TO rer_app');
    console.log('  roles rer_app y rer_worker listos');
  } finally {
    await db.end();
  }
}

async function baseVacia() {
  const db = new pg.Client({ connectionString: urlDueno });
  await db.connect();
  try {
    return (await db.query('SELECT count(*)::int AS n FROM usuario')).rows[0].n === 0;
  } finally {
    await db.end();
  }
}

function lanzar(nombre, archivo, env) {
  const proceso = spawn(process.execPath, [archivo], { env, stdio: 'inherit' });
  proceso.on('exit', (codigo) => {
    console.error(`[nube] ${nombre} terminó con código ${codigo}`);
    if (nombre === 'api') process.exit(codigo ?? 1);
    setTimeout(() => lanzar(nombre, archivo, env), 10_000);
  });
  return proceso;
}

await prepararRoles();
await migrar(urlDueno);
if (await baseVacia()) await sembrar(urlDueno);
else console.log('  la base ya tiene usuarios: no se siembra');

const { MIGRACION_URL: _dueno, SEMILLA_CLAVE: _semilla, RER_APP_CLAVE: _a, RER_WORKER_CLAVE: _w, ...resto } = process.env;
const env = { ...resto, DATABASE_URL: urlDe('rer_app', claves.rer_app), WORKER_DATABASE_URL: urlDe('rer_worker', claves.rer_worker) };
lanzar('worker', path.join(raiz, 'apps', 'worker', 'dist', 'index.js'), env);
const api = lanzar('api', path.join(raiz, 'apps', 'api', 'dist', 'main.js'), env);
for (const senal of ['SIGTERM', 'SIGINT']) process.on(senal, () => api.kill(senal));
