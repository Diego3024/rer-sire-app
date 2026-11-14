// Borra todos los datos y el esquema de la base (solo desarrollo y pruebas).
import pg from 'pg';
import { urlMigracion, esScriptPrincipal } from './entorno.mjs';

export async function reiniciar(url = urlMigracion()) {
  const cliente = new pg.Client({ connectionString: url });
  await cliente.connect();
  try {
    await cliente.query(`
      DROP SCHEMA IF EXISTS pgboss CASCADE;
      DROP SCHEMA public CASCADE;
      CREATE SCHEMA public;
      GRANT USAGE ON SCHEMA public TO rer_app;`);
  } finally {
    await cliente.end();
  }
}

if (esScriptPrincipal(import.meta.url)) {
  reiniciar().then(() => console.log('  base reiniciada')).catch((e) => {
    console.error(e.message);
    process.exit(1);
  });
}
