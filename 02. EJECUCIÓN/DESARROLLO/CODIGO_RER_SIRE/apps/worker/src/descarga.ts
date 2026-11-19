// Trabajo «descargar-sire» (A12): el worker es el único que descifra las credenciales SIRE, solo en memoria
// (A05 §8.4). Deja el archivo cifrado en el lote; la API lo lee con el mismo pipeline que un archivo subido.
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { Pool, PoolClient } from 'pg';
import { Cortocircuito, CredencialSire, ErrorSire, MENSAJE_SIRE_CAIDO, Registro, ResultadoPrueba, SireCliente } from './sire-cliente';

function cifrar(datos: Buffer, clave: Buffer): Buffer {
  const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', clave, iv);
  const texto = Buffer.concat([c.update(datos), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), texto]);
}

function descifrar(paquete: Buffer, clave: Buffer): Buffer {
  const d = createDecipheriv('aes-256-gcm', clave, paquete.subarray(0, 12));
  d.setAuthTag(paquete.subarray(12, 28));
  return Buffer.concat([d.update(paquete.subarray(28)), d.final()]);
}

async function enSistema<T>(pool: Pool, fn: (db: PoolClient) => Promise<T>): Promise<T> {
  const db = await pool.connect();
  try {
    await db.query('BEGIN');
    await db.query(`SELECT set_config('app.alcance', 'TODOS', true), set_config('app.usuario_id', '', true)`);
    const r = await fn(db);
    await db.query('COMMIT');
    return r;
  } catch (e) {
    await db.query('ROLLBACK');
    throw e;
  } finally {
    db.release();
  }
}

interface Lote {
  id: string;
  cliente_id: string;
  periodo_id: string;
  registro: Registro;
  usuario_id: string;
  ruc: string;
  anio_mes: string;
  valores_cifrados: Buffer | null;
  clave_datos_cifrada: Buffer | null;
}

const cortocircuito = new Cortocircuito();

export async function descargarSire(pool: Pool, claveMaestra: Buffer, sire: SireCliente, loteId: string): Promise<void> {
  const lote = await enSistema(pool, async (db) => {
    const { rows } = await db.query<Lote>(
      `SELECT l.id, l.cliente_id, l.periodo_id, l.registro, l.usuario_id, c.ruc, p.anio_mes,
              cr.valores_cifrados, cr.clave_datos_cifrada
         FROM lote_ingesta l
         JOIN cliente c ON c.id = l.cliente_id
         JOIN periodo p ON p.id = l.periodo_id
         LEFT JOIN credencial_sire cr ON cr.cliente_id = l.cliente_id
        WHERE l.id = $1 AND l.origen = 'API' AND l.estado = 'EN_PROCESO' FOR UPDATE OF l`,
      [loteId],
    );
    return rows[0];
  });
  if (!lote) return;

  const avance = (mensaje: string) => enSistema(pool, (db) => db.query('UPDATE lote_ingesta SET mensaje = $2 WHERE id = $1', [loteId, mensaje])).then(() => undefined);
  const bitacora = (db: PoolClient, categoria: string, evento: string, detalle: object) =>
    db.query(
      `INSERT INTO bitacora (categoria, evento, usuario_id, cliente_id, periodo_id, detalle) VALUES ($1, $2, $3, $4, $5, $6)`,
      [categoria, evento, lote.usuario_id, lote.cliente_id, lote.periodo_id, JSON.stringify(detalle)],
    );

  try {
    if (!lote.valores_cifrados || !lote.clave_datos_cifrada) {
      throw new ErrorSire('La empresa ya no tiene credenciales SIRE registradas.', 'CREDENCIALES');
    }
    if (!cortocircuito.permitido()) throw new ErrorSire(MENSAJE_SIRE_CAIDO, 'NO_DISPONIBLE');
    const claveDatos = descifrar(lote.clave_datos_cifrada, claveMaestra);
    const credencial = JSON.parse(descifrar(lote.valores_cifrados, claveDatos).toString('utf8')) as CredencialSire;
    claveDatos.fill(0);

    const archivo = await sire.descargarPropuesta(lote.ruc, lote.registro, lote.anio_mes, credencial, avance);
    cortocircuito.exito();
    await enSistema(pool, async (db) => {
      await db.query('INSERT INTO lote_archivo (lote_id, cliente_id, contenido_cifrado, bytes) VALUES ($1, $2, $3, $4)',
        [loteId, lote.cliente_id, cifrar(archivo.contenido, claveMaestra), archivo.contenido.length]);
      await db.query(
        `UPDATE lote_ingesta SET estado = 'DESCARGADO', nombre_archivo = $2, num_ticket = $3, mensaje = 'Archivo recibido de SUNAT' WHERE id = $1`,
        [loteId, /\.(zip|txt|csv)$/i.test(archivo.nombre) ? archivo.nombre : `${archivo.nombre}.zip`, archivo.ticket],
      );
      await db.query(`UPDATE credencial_sire SET ultimo_uso = now(), resultado_ultimo_uso = 'OK' WHERE cliente_id = $1`, [lote.cliente_id]);
      await bitacora(db, 'SEGURIDAD', 'USO_CREDENCIAL', { lote: loteId, resultado: 'OK' });
      await bitacora(db, 'INGESTA', 'DESCARGA_SIRE_RECIBIDA', { lote: loteId, registro: lote.registro, ticket: archivo.ticket, bytes: archivo.contenido.length });
    });
  } catch (e) {
    const error = e instanceof ErrorSire ? e : new ErrorSire(MENSAJE_SIRE_CAIDO, 'NO_DISPONIBLE');
    if (error.tipo === 'NO_DISPONIBLE') cortocircuito.falla();
    await enSistema(pool, async (db) => {
      await db.query(`UPDATE lote_ingesta SET estado = 'FALLIDO', mensaje = $2 WHERE id = $1`, [loteId, error.message]);
      await db.query(`UPDATE credencial_sire SET ultimo_uso = now(), resultado_ultimo_uso = $2 WHERE cliente_id = $1`, [lote.cliente_id, error.tipo]);
      await bitacora(db, 'SEGURIDAD', 'USO_CREDENCIAL', { lote: loteId, resultado: error.tipo });
      await bitacora(db, 'INGESTA', 'DESCARGA_SIRE_FALLIDA', { lote: loteId, registro: lote.registro, tipo: error.tipo, mensaje: error.message });
    });
  }
}

/** Trabajo «probar-sire»: comprueba las credenciales guardadas sin descargar nada y deja la prueba en la bitácora. */
export async function probarSire(pool: Pool, claveMaestra: Buffer, sire: SireCliente, clienteId: string, usuarioId: string): Promise<ResultadoPrueba> {
  const fila = await enSistema(pool, async (db) => {
    const { rows } = await db.query<{ ruc: string; valores_cifrados: Buffer; clave_datos_cifrada: Buffer }>(
      `SELECT c.ruc, cr.valores_cifrados, cr.clave_datos_cifrada
         FROM cliente c JOIN credencial_sire cr ON cr.cliente_id = c.id WHERE c.id = $1`,
      [clienteId],
    );
    return rows[0];
  });
  let resultado: ResultadoPrueba;
  if (!fila) {
    resultado = {
      ok: false,
      autenticacion: { ok: false, detalle: 'La empresa no tiene credenciales SIRE registradas.' },
      autorizacion: { ok: false, detalle: 'No se comprobó.' },
    };
  } else {
    let credencial: CredencialSire;
    try {
      const claveDatos = descifrar(fila.clave_datos_cifrada, claveMaestra);
      credencial = JSON.parse(descifrar(fila.valores_cifrados, claveDatos).toString('utf8')) as CredencialSire;
      claveDatos.fill(0);
    } catch {
      return {
        ok: false,
        autenticacion: { ok: false, detalle: 'El sistema no pudo descifrar las credenciales guardadas (la clave maestra del servidor cambió). Vuelve a registrarlas.' },
        autorizacion: { ok: false, detalle: 'No se comprobó.' },
      };
    }
    resultado = await sire.probar(fila.ruc, credencial);
  }
  const tipo = resultado.ok ? 'OK' : resultado.autenticacion.ok ? 'RESPUESTA' : 'CREDENCIALES';
  await enSistema(pool, async (db) => {
    if (fila) await db.query(`UPDATE credencial_sire SET ultimo_uso = now(), resultado_ultimo_uso = $2 WHERE cliente_id = $1`, [clienteId, tipo]);
    await db.query(
      `INSERT INTO bitacora (categoria, evento, usuario_id, cliente_id, detalle) VALUES ('SEGURIDAD', 'PRUEBA_CONEXION_SIRE', $1, $2, $3)`,
      [usuarioId, clienteId, JSON.stringify({ resultado: tipo, autenticacion: resultado.autenticacion.ok, autorizacion: resultado.autorizacion.ok })],
    );
  });
  return resultado;
}
