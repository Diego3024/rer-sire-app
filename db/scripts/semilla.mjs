// Datos de demostración, todos ficticios: el Estudio Contable ABC, su contador y dos practicantes,
// y tres empresas RER con RUC de prueba. La contraseña de todos es SEMILLA_CLAVE (.env).
import argon2 from 'argon2';
import pg from 'pg';
import { esScriptPrincipal, urlMigracion } from './entorno.mjs';

const OPCIONES_ARGON2 = { type: argon2.argon2id, memoryCost: 19456, timeCost: 2, parallelism: 1 };

const USUARIOS = [
  { clave: 'javier', nombre: 'Javier Huaraca Herrera', correo: 'javier.huaraca@estudioabc.test', roles: ['CONTADOR', 'ADMINISTRADOR'] },
  { clave: 'lucia', nombre: 'Lucía Paredes Ramos', correo: 'lucia.paredes@estudioabc.test', roles: ['PRACTICANTE'] },
  { clave: 'martin', nombre: 'Martín Salazar Cueva', correo: 'martin.salazar@estudioabc.test', roles: ['PRACTICANTE'] },
];

const EMPRESAS = [
  { ruc: '20999000011', razon: 'COMERCIAL ANDINA DEMO S.A.C.', domicilio: 'Av. Los Próceres 120, Lima', titular: 'lucia' },
  { ruc: '20999000020', razon: 'INVERSIONES DEL SUR DEMO E.I.R.L.', domicilio: 'Jr. Arequipa 455, Lima', titular: 'martin' },
  { ruc: '20999000038', razon: 'SERVICIOS GENERALES NORTE DEMO S.R.L.', domicilio: 'Calle Las Flores 78, Trujillo', titular: 'lucia' },
];

export async function sembrar(url = urlMigracion(), clave = process.env.SEMILLA_CLAVE) {
  if (!clave || clave.length < 10) throw new Error('Falta SEMILLA_CLAVE (mínimo 10 caracteres) en .env');
  const db = new pg.Client({ connectionString: url });
  await db.connect();
  try {
    await db.query('BEGIN');
    const hash = await argon2.hash(clave, OPCIONES_ARGON2);
    const ids = {};
    for (const u of USUARIOS) {
      const { rows } = await db.query(
        `INSERT INTO usuario (nombre, correo, hash_contrasena, debe_cambiar_contrasena)
         VALUES ($1, $2, $3, false) RETURNING id`,
        [u.nombre, u.correo, hash],
      );
      ids[u.clave] = rows[0].id;
    }
    for (const u of USUARIOS) {
      for (const rol of u.roles) {
        await db.query('INSERT INTO usuario_rol (usuario_id, rol, otorgado_por) VALUES ($1, $2, $3)', [ids[u.clave], rol, ids.javier]);
      }
    }
    await db.query(`SELECT set_config('app.usuario_id', $1, true), set_config('app.alcance', 'TODOS', true)`, [ids.javier]);
    for (const e of EMPRESAS) {
      const { rows } = await db.query(
        `INSERT INTO cliente (ruc, razon_social, domicilio_fiscal, creado_por) VALUES ($1, $2, $3, $4) RETURNING id`,
        [e.ruc, e.razon, e.domicilio, ids.javier],
      );
      await db.query(
        `INSERT INTO asignacion (cliente_id, usuario_id, tipo, motivo, asignado_por)
         VALUES ($1, $2, 'TITULAR', 'Asignación inicial de la cartera', $3)`,
        [rows[0].id, ids[e.titular], ids.javier],
      );
      e.id = rows[0].id;
    }
    await db.query(`SELECT crear_periodos_del_mes('202609')`);
    await db.query(`SELECT crear_periodo($1, '202607')`, [EMPRESAS[0].id]);
    await db.query('COMMIT');
    console.log(`  ${USUARIOS.length} usuarios y ${EMPRESAS.length} empresas de demostración`);
  } catch (e) {
    await db.query('ROLLBACK');
    throw e;
  } finally {
    await db.end();
  }
}

if (esScriptPrincipal(import.meta.url)) {
  sembrar().catch((e) => {
    console.error(e.message);
    process.exit(1);
  });
}
