// A11 · Importación SIRE por archivo y sincronización por CAR; A12 · lado de la API de la descarga.
// Casos del Plan QA (A08): F05-04 a F05-09, F06-01 a F06-03, F10-01 y F16-02.
import { INestApplication } from '@nestjs/common';
import AdmZip from 'adm-zip';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { Client } from 'pg';
import { cifrar } from '../src/comun/cifrado.service';
import { crearApp, crearEmpresa, crearUsuario, encolados, ingresar, sql } from './apoyo';

let app: INestApplication;
let adminId: string;
const DATOS = path.join(__dirname, 'datos');
const RUC_FIXTURE = '20999000011';

beforeAll(async () => {
  app = await crearApp();
  adminId = (await crearUsuario(['ADMINISTRADOR'])).id;
});
afterAll(async () => {
  await app.close();
});

/** Los archivos anonimizados son de COMERCIAL ANDINA DEMO; se cambia el RUC por el de la empresa de la prueba. */
function archivo(nombre: string, ruc: string, cambiar?: (lineas: string[]) => string[]): Buffer {
  let lineas = readFileSync(path.join(DATOS, nombre), 'utf8').split('\n').filter(Boolean).map((l) => l.replaceAll(RUC_FIXTURE, ruc));
  if (cambiar) lineas = cambiar(lineas);
  return Buffer.from(lineas.join('\n') + '\n', 'utf8');
}

async function escenario(estado = 'PENDIENTE') {
  const practicante = await crearUsuario(['PRACTICANTE']);
  const empresa = await crearEmpresa(adminId, practicante.id);
  const [p] = await sql<{ id: string }>(
    `INSERT INTO periodo (cliente_id, anio_mes, estado, creado_por) VALUES ($1, '202609', $2, $3) RETURNING id`,
    [empresa.id, estado, adminId],
  );
  const s = await ingresar(app, practicante);
  const base = `/api/empresas/${empresa.id}/periodos/202609`;
  const subir = (registro: string, contenido: Buffer, nombre = 'propuesta.csv') =>
    s.con('post', `${base}/importaciones`).field('registro', registro).attach('archivo', contenido, nombre);
  const aplicar = (loteId: string) => s.con('post', `${base}/importaciones/${loteId}/aplicacion`);
  return { practicante, empresa, periodoId: p.id, s, base, subir, aplicar };
}

const estados = (clienteId: string, registro: string) =>
  sql<{ estado_revision: string; n: number }>(
    `SELECT estado_revision, count(*)::int AS n FROM comprobante WHERE cliente_id = $1 AND registro = $2 GROUP BY 1 ORDER BY 1`,
    [clienteId, registro],
  );

describe('importación por archivo (RF-04, RF-05)', () => {
  it('F05-05: un .csv válido de ventas muestra el resumen y, al aplicarlo, las ventas llegan contabilizadas', async () => {
    const e = await escenario();
    const previa = await e.subir('VENTA', archivo('VENTAS_RVIE_202609_anonimizado.csv', e.empresa.ruc));
    expect(previa.status).toBe(201);
    expect(previa.body).toMatchObject({ estado: 'PREVIA', origen: 'ARCHIVO', filasLeidas: 13, filasRechazadas: 0, nuevos: 13, seMantienen: 0, excluidosSire: 0 });
    expect(await estados(e.empresa.id, 'VENTA')).toEqual([]);
    const r = await e.aplicar(previa.body.loteId);
    expect(r.body.estado).toBe('COMPLETADO');
    expect(await estados(e.empresa.id, 'VENTA')).toEqual([{ estado_revision: 'CONTABILIZADA', n: 13 }]);
    const [ev] = await sql(`SELECT detalle FROM bitacora WHERE cliente_id = $1 AND evento = 'LOTE_CARGADO'`, [e.empresa.id]);
    expect(ev.detalle).toMatchObject({ registro: 'VENTA', origen: 'ARCHIVO', nuevos: 13, filas_leidas: 13 });
    const [guardado] = await sql(`SELECT contenido_cifrado, bytes FROM lote_archivo WHERE lote_id = $1`, [previa.body.loteId]);
    expect(guardado.contenido_cifrado.toString('latin1')).not.toContain('CAR SUNAT');
    const [suma] = await sql(`SELECT sum(total)::text AS t FROM comprobante WHERE cliente_id = $1`, [e.empresa.id]);
    expect(suma.t).toBe('2399.99');
  });

  it('F05-04 y F10-01: un .txt de compras llega por revisar y el courier en dólares se convierte con el tipo de cambio de SIRE', async () => {
    const e = await escenario();
    const txt = archivo('COMPRAS_RCE_202609_anonimizado.csv', e.empresa.ruc, (ls) => ls.map((l) => l.replaceAll(',', '|')));
    const previa = await e.subir('COMPRA', txt, 'propuesta.txt');
    expect(previa.body).toMatchObject({ filasLeidas: 38, nuevos: 38, filasRechazadas: 0 });
    await e.aplicar(previa.body.loteId).expect(201);
    expect(await estados(e.empresa.id, 'COMPRA')).toEqual([{ estado_revision: 'POR_REVISAR', n: 38 }]);
    const [courier] = await sql(
      `SELECT moneda, tipo_cambio::text, importe_original::text, no_gravado::text, total::text, es_importacion
         FROM comprobante WHERE cliente_id = $1 AND tipo_comprobante = '53' AND numero = '09937210'`,
      [e.empresa.id],
    );
    expect(courier).toEqual({ moneda: 'USD', tipo_cambio: '3.442', importe_original: '133.21', no_gravado: '458.51', total: '458.51', es_importacion: true });
    const [lote] = await sql(`SELECT version_layout FROM lote_ingesta WHERE id = $1`, [previa.body.loteId]);
    expect(lote.version_layout).toBe('SIRE-RCE-80C');
  });

  it('acepta el .zip que entrega SIRE', async () => {
    const e = await escenario();
    const zip = new AdmZip();
    zip.addFile('LE2099900001120260900140400001EXP2.txt', archivo('VENTAS_RVIE_202609_anonimizado.csv', e.empresa.ruc));
    const r = await e.subir('VENTA', zip.toBuffer(), 'ventas.zip');
    expect(r.body).toMatchObject({ estado: 'PREVIA', nuevos: 13 });
  });

  it('F05-06: un archivo de otro periodo o de otra empresa no carga nada', async () => {
    const e = await escenario();
    const otraEmpresa = await e.subir('VENTA', archivo('VENTAS_RVIE_202609_anonimizado.csv', '20999000020'));
    expect(otraEmpresa.status).toBe(400);
    expect(otraEmpresa.body.mensaje).toMatch(/otro periodo o de otra empresa/);
    const otroMes = await e.subir('VENTA', archivo('VENTAS_RVIE_202609_anonimizado.csv', e.empresa.ruc, (ls) => ls.map((l) => l.replace(',202609,', ',202608,'))));
    expect(otroMes.status).toBe(400);
    const registroCambiado = await e.subir('COMPRA', archivo('VENTAS_RVIE_202609_anonimizado.csv', e.empresa.ruc));
    expect(registroCambiado.status).toBe(400);
    expect(registroCambiado.body.mensaje).toMatch(/es de ventas/);
    expect(await sql(`SELECT 1 FROM lote_ingesta WHERE cliente_id = $1`, [e.empresa.id])).toHaveLength(0);
    expect(await sql(`SELECT 1 FROM bitacora WHERE cliente_id = $1 AND evento = 'LOTE_RECHAZADO'`, [e.empresa.id])).toHaveLength(3);
  });

  it('F05-09: las filas inválidas van al reporte de errores y el resto se carga', async () => {
    const e = await escenario();
    const conErrores = archivo('COMPRAS_RCE_202609_anonimizado.csv', e.empresa.ruc, (ls) =>
      ls.map((l, i) => (i >= 1 && i <= 3 ? l.split(',').map((c, j) => (j === 12 ? '' : c)).join(',') : l)));
    const r = await e.subir('COMPRA', conErrores);
    expect(r.body).toMatchObject({ filasLeidas: 38, filasRechazadas: 3, nuevos: 35 });
    expect(r.body.errores.map((x: { fila: number }) => x.fila)).toEqual([2, 3, 4]);
    expect(r.body.errores[0].mensaje).toMatch(/RUC/);
  });

  it('F05-08: un archivo de más de 10 MB se rechaza', async () => {
    const e = await escenario();
    const grande = Buffer.concat([archivo('VENTAS_RVIE_202609_anonimizado.csv', e.empresa.ruc), Buffer.alloc(10.5 * 1024 * 1024, 32)]);
    const r = await e.subir('VENTA', grande);
    expect(r.status).toBe(413);
    expect(r.body.mensaje).toBe('El archivo pasa los 10 MB permitidos.');
  });

  it('un mes enviado a revisión no acepta cargas; el practicante sin la empresa y el administrador reciben 403', async () => {
    const e = await escenario('EN_REVISION_HUMANA');
    const r = await e.subir('VENTA', archivo('VENTAS_RVIE_202609_anonimizado.csv', e.empresa.ruc));
    expect(r.status).toBe(409);
    const ajeno = await ingresar(app, await crearUsuario(['PRACTICANTE']));
    const r2 = await ajeno.con('post', `${e.base}/importaciones`).field('registro', 'VENTA').attach('archivo', Buffer.from('x'), 'a.csv');
    expect(r2.status).toBe(403);
    const admin = await ingresar(app, await crearUsuario(['ADMINISTRADOR']));
    const r3 = await admin.con('post', `${e.base}/importaciones`).field('registro', 'VENTA').attach('archivo', Buffer.from('x'), 'a.csv');
    expect(r3.status).toBe(403);
  });
});

describe('sincronización por CAR (RF-22)', () => {
  it('F05-07: el mismo archivo dos veces avisa que está repetido y no duplica comprobantes', async () => {
    const e = await escenario();
    const contenido = archivo('COMPRAS_RCE_202609_anonimizado.csv', e.empresa.ruc);
    await e.aplicar((await e.subir('COMPRA', contenido)).body.loteId).expect(201);
    const otraVez = await e.subir('COMPRA', contenido);
    expect(otraVez.body.archivoRepetido).not.toBeNull();
    expect(otraVez.body).toMatchObject({ nuevos: 0, seMantienen: 38, excluidosSire: 0 });
    await e.aplicar(otraVez.body.loteId).expect(201);
    expect(await estados(e.empresa.id, 'COMPRA')).toEqual([{ estado_revision: 'POR_REVISAR', n: 38 }]);
  });

  it('F06-01 y F06-02: los que ya no están en SIRE pasan a «Excluido en SIRE», los que siguen conservan su estado y los nuevos llegan por revisar', async () => {
    const e = await escenario();
    await e.aplicar((await e.subir('COMPRA', archivo('COMPRAS_RCE_202609_anonimizado.csv', e.empresa.ruc))).body.loteId).expect(201);
    const [primero] = await sql<{ car: string }>(`SELECT car FROM comprobante WHERE cliente_id = $1 ORDER BY fila_origen LIMIT 1`, [e.empresa.id]);
    await sql(`UPDATE comprobante SET estado_revision = 'CONTABILIZADA' WHERE cliente_id = $1 AND car = $2`, [e.empresa.id, primero.car]);

    const alto = readFileSync(path.join(DATOS, 'COMPRAS_RCE_202609_alto_volumen.csv'), 'utf8').split('\n').filter(Boolean).map((l) => l.replaceAll(RUC_FIXTURE, e.empresa.ruc));
    const segundaDescarga = archivo('COMPRAS_RCE_202609_anonimizado.csv', e.empresa.ruc, (ls) => [...ls.slice(0, ls.length - 5), alto[40], alto[41]]);
    const previa = await e.subir('COMPRA', segundaDescarga);
    expect(previa.body).toMatchObject({ nuevos: 2, seMantienen: 33, excluidosSire: 5 });
    await e.aplicar(previa.body.loteId).expect(201);

    const excluidos = await sql(`SELECT motivo_exclusion FROM comprobante WHERE cliente_id = $1 AND estado_revision = 'EXCLUIDA'`, [e.empresa.id]);
    expect(excluidos).toHaveLength(5);
    expect(new Set(excluidos.map((x) => x.motivo_exclusion))).toEqual(new Set(['Excluido en SIRE']));
    const [conservado] = await sql(`SELECT estado_revision FROM comprobante WHERE cliente_id = $1 AND car = $2`, [e.empresa.id, primero.car]);
    expect(conservado.estado_revision).toBe('CONTABILIZADA');
    expect(await estados(e.empresa.id, 'COMPRA')).toEqual([
      { estado_revision: 'CONTABILIZADA', n: 1 }, { estado_revision: 'EXCLUIDA', n: 5 }, { estado_revision: 'POR_REVISAR', n: 34 },
    ]);

    // Si vuelven a aparecer en SIRE, regresan por revisar.
    const completo = archivo('COMPRAS_RCE_202609_anonimizado.csv', e.empresa.ruc);
    const tercera = await e.subir('COMPRA', completo);
    expect(tercera.body).toMatchObject({ nuevos: 0, seMantienen: 38, excluidosSire: 2 });
    await e.aplicar(tercera.body.loteId).expect(201);
    expect(await estados(e.empresa.id, 'COMPRA')).toEqual([
      { estado_revision: 'CONTABILIZADA', n: 1 }, { estado_revision: 'EXCLUIDA', n: 2 }, { estado_revision: 'POR_REVISAR', n: 37 },
    ]);
  });

  it('el resumen previo lista los que salen; una fila editada o dañada no deja su comprobante como «Excluido en SIRE»', async () => {
    const e = await escenario();
    await e.aplicar((await e.subir('COMPRA', archivo('COMPRAS_RCE_202609_anonimizado.csv', e.empresa.ruc))).body.loteId).expect(201);
    const cab = archivo('COMPRAS_RCE_202609_anonimizado.csv', e.empresa.ruc).toString('utf8').replace(/^\uFEFF/, '').split('\n')[0].split(',');
    const col = (n: string) => cab.indexOf(n);
    const editado = archivo('COMPRAS_RCE_202609_anonimizado.csv', e.empresa.ruc, (ls) => {
      const fila2 = ls[1].split(',');
      fila2[col('Serie del CDP')] = 'F999';
      const fila3 = ls[2].split(',');
      fila3[col('Total CP')] = '';
      return [ls[0], fila2.join(','), fila3.join(','), ...ls.slice(3, ls.length - 1)];
    });
    const previa = await e.subir('COMPRA', editado);
    expect(previa.body.filasRechazadas).toBe(2);
    expect(previa.body.errores.map((x: { mensaje: string }) => x.mensaje)).toEqual([
      expect.stringMatching(/no coinciden con el CAR de SUNAT/), expect.stringMatching(/falta el total/),
    ]);
    expect(previa.body.excluidosSire).toBe(1);
    expect(previa.body.cambios.cargados).toBe(38);
    expect(previa.body.cambios.salen).toHaveLength(1);
    expect(previa.body.cambios.conError.map((x: { fila: number }) => x.fila)).toEqual([2, 3]);
    await e.aplicar(previa.body.loteId).expect(201);
    expect(await estados(e.empresa.id, 'COMPRA')).toEqual([{ estado_revision: 'EXCLUIDA', n: 1 }, { estado_revision: 'POR_REVISAR', n: 37 }]);
  });

  it('acepta el archivo abierto y guardado en Excel (punto y coma, tipo sin cero, fecha d/mm y fila de totales)', async () => {
    const e = await escenario();
    const excel = archivo('COMPRAS_RCE_202609_anonimizado.csv', e.empresa.ruc, (ls) => {
      const cab = ls[0].replace(/^\uFEFF/, '').split(',');
      const filas = ls.map((l, i) => {
        const c = l.split(',');
        if (i > 0) {
          c[cab.indexOf('Tipo CP/Doc.')] = String(Number(c[cab.indexOf('Tipo CP/Doc.')]));
          c[cab.indexOf('Fecha de emisión')] = c[cab.indexOf('Fecha de emisión')].replace(/^0/, '');
        }
        return c.join(';');
      });
      return [...filas, cab.map((n) => (n === 'Total CP' ? '9999.99' : '')).join(';')];
    });
    const previa = await e.subir('COMPRA', Buffer.from(excel.toString('utf8').replace(/\n/g, '\r\n')));
    expect(previa.body).toMatchObject({ filasLeidas: 38, filasRechazadas: 0, nuevos: 38 });
    expect(previa.body.avisos).toHaveLength(1);
  });

  it('F06-03: cancelar en el resumen previo no cambia ningún comprobante', async () => {
    const e = await escenario();
    const previa = await e.subir('VENTA', archivo('VENTAS_RVIE_202609_anonimizado.csv', e.empresa.ruc));
    const r = await e.s.con('post', `${e.base}/importaciones/${previa.body.loteId}/descarte`);
    expect(r.status).toBe(201);
    expect(await estados(e.empresa.id, 'VENTA')).toEqual([]);
    expect((await e.aplicar(previa.body.loteId)).status).toBe(409);
    const [ev] = await sql(`SELECT evento FROM bitacora WHERE cliente_id = $1 AND evento = 'LOTE_DESCARTADO'`, [e.empresa.id]);
    expect(ev).toBeDefined();
  });

  it('los montos que vienen de SUNAT no se pueden modificar; el estado de revisión sí', async () => {
    const e = await escenario();
    await e.aplicar((await e.subir('VENTA', archivo('VENTAS_RVIE_202609_anonimizado.csv', e.empresa.ruc))).body.loteId).expect(201);
    const db = new Client({ connectionString: process.env.TEST_DATABASE_URL });
    await db.connect();
    try {
      await db.query('BEGIN');
      await db.query(`SELECT set_config('app.alcance', 'TODOS', true)`);
      await expect(db.query(`UPDATE comprobante SET total = 1 WHERE cliente_id = $1`, [e.empresa.id])).rejects.toThrow(/no se pueden modificar/);
      await db.query('ROLLBACK');
      await db.query('BEGIN');
      await db.query(`SELECT set_config('app.alcance', 'TODOS', true)`);
      const ok = await db.query(`UPDATE comprobante SET estado_revision = 'POR_REVISAR' WHERE cliente_id = $1`, [e.empresa.id]);
      expect(ok.rowCount).toBe(13);
      await db.query('ROLLBACK');
      // RF-23 (A14) permite eliminar, pero solo dentro del contexto de la empresa: sin él, el aislamiento no deja borrar nada.
      expect((await db.query(`DELETE FROM comprobante WHERE cliente_id = $1`, [e.empresa.id])).rowCount).toBe(0);
    } finally {
      await db.end();
    }
  });
});

describe('alto volumen (RF-18, RNF-02)', () => {
  it('F16-02: 1 050 comprobantes (450 compras y 600 ventas) se cargan en menos de 60 segundos', async () => {
    const e = await escenario();
    const inicio = Date.now();
    for (const [registro, nombre, cantidad] of [['COMPRA', 'COMPRAS_RCE_202609_alto_volumen.csv', 450], ['VENTA', 'VENTAS_RVIE_202609_alto_volumen.csv', 600]] as const) {
      const previa = await e.subir(registro, archivo(nombre, e.empresa.ruc));
      expect(previa.body).toMatchObject({ filasLeidas: cantidad, filasRechazadas: 0, nuevos: cantidad });
      await e.aplicar(previa.body.loteId).expect(201);
    }
    const segundos = (Date.now() - inicio) / 1000;
    expect(segundos).toBeLessThan(60);
    const [n] = await sql(`SELECT count(*)::int AS n FROM comprobante WHERE cliente_id = $1`, [e.empresa.id]);
    expect(n.n).toBe(1050);
    const pagina = await e.s.con('get', `${e.base}/comprobantes?registro=VENTA&pagina=2&porPagina=50`);
    expect(pagina.body.totalFilas).toBe(600);
    expect(pagina.body.filas).toHaveLength(50);
    console.log(`F16-02: 1 050 comprobantes en ${segundos.toFixed(1)} s`);
  });
});

describe('descarga por la API de SIRE: lado de la API (RF-06, A12)', () => {
  it('sin credenciales SIRE se pide importar el archivo; con credenciales se crea el lote y se encola', async () => {
    const e = await escenario();
    const sin = await e.s.con('post', `${e.base}/descargas-sire`).send({ registro: 'COMPRA' });
    expect(sin.status).toBe(409);
    expect(sin.body.mensaje).toMatch(/importa el archivo/);

    await sql(`INSERT INTO credencial_sire (cliente_id, valores_cifrados, clave_datos_cifrada, registrada_por) VALUES ($1, '\\x00', '\\x00', $2)`, [e.empresa.id, adminId]);
    const r = await e.s.con('post', `${e.base}/descargas-sire`).send({ registro: 'COMPRA' });
    expect(r.status).toBe(201);
    expect(encolados).toContain(r.body.loteId);
    const repetida = await e.s.con('post', `${e.base}/descargas-sire`).send({ registro: 'COMPRA' });
    expect(repetida.status).toBe(409);
    const enCurso = await e.s.con('get', `${e.base}/importaciones/${r.body.loteId}`);
    expect(enCurso.body).toMatchObject({ estado: 'EN_PROCESO', origen: 'API' });

    // El worker deja el archivo descargado; la API lo lee con el mismo pipeline que un archivo subido.
    const zip = new AdmZip();
    zip.addFile('propuesta.txt', archivo('COMPRAS_RCE_202609_anonimizado.csv', e.empresa.ruc));
    const kek = Buffer.from(process.env.CLAVE_MAESTRA!, 'base64');
    await sql(`INSERT INTO lote_archivo (lote_id, cliente_id, contenido_cifrado, bytes) VALUES ($1, $2, $3, $4)`,
      [r.body.loteId, e.empresa.id, cifrar(zip.toBuffer(), kek), 1]);
    await sql(`UPDATE lote_ingesta SET estado = 'DESCARGADO', nombre_archivo = 'propuesta.zip' WHERE id = $1`, [r.body.loteId]);
    const previa = await e.s.con('get', `${e.base}/importaciones/${r.body.loteId}`);
    expect(previa.body).toMatchObject({ estado: 'PREVIA', origen: 'API', nuevos: 38 });
    await e.aplicar(r.body.loteId).expect(201);
    const [lote] = await sql(`SELECT origen, estado FROM lote_ingesta WHERE id = $1`, [r.body.loteId]);
    expect(lote).toEqual({ origen: 'API', estado: 'COMPLETADO' });
  });
});
