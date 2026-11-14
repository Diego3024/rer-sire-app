// Aplica en orden los archivos de db/migraciones que aún no están en schema_migraciones.
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import pg from 'pg';
import { raiz, urlMigracion, esScriptPrincipal } from './entorno.mjs';

export async function migrar(url = urlMigracion()) {
  const cliente = new pg.Client({ connectionString: url });
  await cliente.connect();
  try {
    await cliente.query(`CREATE TABLE IF NOT EXISTS schema_migraciones (
      archivo text PRIMARY KEY, aplicada_en timestamptz NOT NULL DEFAULT now())`);
    const { rows } = await cliente.query('SELECT archivo FROM schema_migraciones');
    const aplicadas = new Set(rows.map((r) => r.archivo));
    const carpeta = path.join(raiz, 'db', 'migraciones');
    const pendientes = readdirSync(carpeta).filter((f) => f.endsWith('.sql') && !aplicadas.has(f)).sort();
    for (const archivo of pendientes) {
      await cliente.query('BEGIN');
      try {
        await cliente.query(readFileSync(path.join(carpeta, archivo), 'utf8'));
        await cliente.query('INSERT INTO schema_migraciones (archivo) VALUES ($1)', [archivo]);
        await cliente.query('COMMIT');
        console.log(`  aplicada ${archivo}`);
      } catch (e) {
        await cliente.query('ROLLBACK');
        throw new Error(`${archivo}: ${e.message}`);
      }
    }
    if (pendientes.length === 0) console.log('  sin migraciones pendientes');
  } finally {
    await cliente.end();
  }
}

if (esScriptPrincipal(import.meta.url)) {
  migrar().catch((e) => {
    console.error(e.message);
    process.exit(1);
  });
}
