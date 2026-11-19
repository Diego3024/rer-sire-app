// A14 · Reglas versionadas y revisión de comprobantes (RF-09 a RF-12, RF-23). Casos F07, F08 y F09 del Plan QA.
import { INestApplication } from '@nestjs/common';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { conCar, crearApp, crearEmpresa, crearUsuario, ingresar, rucAleatorio, sql, type UsuarioPrueba } from './apoyo';

let app: INestApplication;
let admin: UsuarioPrueba;
let contador: UsuarioPrueba;
const DATOS = path.join(__dirname, 'datos');
const cabecera = (archivo: string) => readFileSync(path.join(DATOS, archivo), 'utf8').replace(/^﻿/, '').split('\n')[0].split(',');
const CAB = { COMPRA: cabecera('COMPRAS_RCE_202609_anonimizado.csv'), VENTA: cabecera('VENTAS_RVIE_202609_anonimizado.csv') };
type Registro = keyof typeof CAB;

function fila(registro: Registro, ruc: string, v: Record<string, string>): string {
  const comunes: Record<string, string> = registro === 'COMPRA'
    ? { RUC: ruc, 'Apellidos y Nombres o Razón social': 'DEMO', Periodo: '202609', 'Fecha de emisión': '10/09/2026', Moneda: 'PEN', 'Tipo de Cambio': '1.000', 'Tipo Doc Identidad': '6', 'Est. Comp.': '1' }
    : { Ruc: ruc, 'Razon Social': 'DEMO', Periodo: '202609', 'Fecha de emisión': '10/09/2026', Moneda: 'PEN', 'Tipo Cambio': '1.000', 'Tipo Doc Identidad': '6', 'Est. Comp': '1' };
  const valores = conCar(registro, ruc, { ...comunes, ...v });
  return CAB[registro].map((c) => valores[c] ?? (/^(BI|IGV|Valor|Mto|ISC|ICBPER|Otros|Dscto|IVAP)/.test(c) ? '0.00' : '')).join(',');
}

const factura = (car: string, serie: string, numero: string, ruc: string, base: number, extra: Record<string, string> = {}) => ({
  'CAR SUNAT': car, 'Tipo CP/Doc.': '01', 'Serie del CDP': serie, 'Nro CP o Doc. Nro Inicial (Rango)': numero, 'Nro Doc Identidad': ruc,
  'BI Gravado DG': base.toFixed(2), 'IGV / IPM DG': (base * 0.18).toFixed(2), 'Total CP': (base * 1.18).toFixed(2), ...extra,
});
const venta = (car: string, numero: string, base: number, extra: Record<string, string> = {}) => ({
  'CAR SUNAT': car, 'Tipo CP/Doc.': '01', 'Serie del CDP': 'E001', 'Nro CP o Doc. Nro Inicial (Rango)': numero, 'Nro Doc Identidad': rucAleatorio(),
  'BI Gravada': base.toFixed(2), 'IGV / IPM': (base * 0.18).toFixed(2), 'Total CP': (base * 1.18).toFixed(2), ...extra,
});

beforeAll(async () => {
  app = await crearApp();
  admin = await crearUsuario(['ADMINISTRADOR']);
  contador = await crearUsuario(['CONTADOR']);
});
afterAll(async () => {
  await app.close();
});

async function escenario() {
  const practicante = await crearUsuario(['PRACTICANTE']);
  const empresa = await crearEmpresa(admin.id, practicante.id);
  await sql(`INSERT INTO periodo (cliente_id, anio_mes, creado_por) VALUES ($1, '202609', $2)`, [empresa.id, admin.id]);
  const s = await ingresar(app, practicante);
  const base = `/api/empresas/${empresa.id}/periodos/202609`;
  const cargar = async (registro: Registro, filas: Array<Record<string, string>>, mes = '202609') => {
    if (mes !== '202609') await sql(`INSERT INTO periodo (cliente_id, anio_mes, creado_por) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING`, [empresa.id, mes, admin.id]);
    const contenido = Buffer.from([CAB[registro].join(','), ...filas.map((v) => fila(registro, empresa.ruc, v))].join('\n'));
    const previa = await s.con('post', `/api/empresas/${empresa.id}/periodos/${mes}/importaciones`).field('registro', registro).attach('archivo', contenido, `${registro}-${Math.random()}.csv`);
    expect(previa.body.errores).toEqual([]);
    await s.con('post', `/api/empresas/${empresa.id}/periodos/${mes}/importaciones/${previa.body.loteId}/aplicacion`).expect(201);
  };
  const lista = async (registro: Registro, q = '') => (await s.con('get', `${base}/comprobantes?registro=${registro}&porPagina=200${q}`)).body;
  const porDoc = async (registro: Registro, doc: string) => (await lista(registro)).filas.find((f: { serie: string; numero: string }) => `${f.serie}-${f.numero}` === doc);
  return { practicante, empresa, s, base, cargar, lista, porDoc };
}

const codigos = (f: { alertas: Array<{ codigo: string }> }) => f.alertas.map((a) => a.codigo).sort();

describe('reglas que alertan (F07, RF-09 y RF-10)', () => {
  it('F07-01 a F07-05: duplicado, No Habido, nota de crédito mayor, IGV 10 % y la alerta no cambia el estado', async () => {
    const e = await escenario();
    const proveedor = rucAleatorio();
    const observado = rucAleatorio();
    await sql(`INSERT INTO proveedor_observado (ruc, condicion, fuente, registrado_por) VALUES ($1, 'NO HABIDO', 'Consulta RUC SUNAT', $2)`, [observado, admin.id]);
    await e.cargar('COMPRA', [{ ...factura('C2', 'F001', '0010', proveedor, 300), Periodo: '202608', 'Fecha de emisión': '10/08/2026' }], '202608');
    await e.cargar('COMPRA', [
      factura('C1', 'F001', '10', proveedor, 300),
      factura('C3', 'F002', '20', observado, 100),
      { 'CAR SUNAT': 'C4', 'Tipo CP/Doc.': '07', 'Serie del CDP': 'F001', 'Nro CP o Doc. Nro Inicial (Rango)': '5', 'Nro Doc Identidad': proveedor,
        'BI Gravado DG': '-500.00', 'IGV / IPM DG': '-90.00', 'Total CP': '-590.00', 'Tipo CP Modificado': '01', 'Serie CP Modificado': 'F002', 'Nro CP Modificado': '20' },
      { ...factura('C5', 'F003', '30', proveedor, 100), 'IGV / IPM DG': '10.00', 'Total CP': '110.00' },
    ]);
    const lista = await e.lista('COMPRA');
    const doc = (d: string) => lista.filas.find((f: { serie: string; numero: string }) => `${f.serie}-${f.numero}` === d);
    expect(doc('F001-10').alertas.find((a: { codigo: string }) => a.codigo === 'DUPLICADO').mensaje).toMatch(/F001-0010 cargado en 202608/);
    const noHabido = doc('F002-20').alertas.find((a: { codigo: string }) => a.codigo === 'NO_HABIDO');
    expect(noHabido).toMatchObject({ severidad: 'CRITICA', version: 1, nombre: 'Proveedor observado por SUNAT' });
    expect(noHabido.mensaje).toMatch(/no habido según Consulta RUC SUNAT/);
    expect(doc('F001-5').alertas.find((a: { codigo: string }) => a.codigo === 'NC_MAYOR').mensaje).toMatch(/resta S\/ 590.00 y F002-20 suma S\/ 118.00/);
    expect(codigos(doc('F003-30'))).toEqual(['IGV_10']);
    // F07-05: las alertas no deciden; todo sigue «Por revisar».
    expect(lista.filas.every((f: { estado: string }) => f.estado === 'POR_REVISAR')).toBe(true);
    expect(lista.alertas.find((a: { codigo: string }) => a.codigo === 'DUPLICADO').cantidad).toBe(1);
    // Filtro por alerta y búsqueda por documento, RUC o razón social.
    expect((await e.lista('COMPRA', '&alerta=CRITICA')).filas.map((f: { numero: string }) => f.numero)).toEqual(['20']);
    expect((await e.lista('COMPRA', '&alerta=TODAS')).totalFilas).toBe(3);
    expect((await e.lista('COMPRA', '&buscar=F003')).totalFilas).toBe(1);
    const bitacora = await sql(`SELECT detalle FROM bitacora WHERE cliente_id = $1 AND evento = 'LOTE_CARGADO' AND periodo_id = (SELECT id FROM periodo WHERE cliente_id = $1 AND anio_mes = '202609')`, [e.empresa.id]);
    expect(bitacora[0].detalle.alertas).toBe(4);
  });

  it('ventas: salto de correlativo, anulado, moneda extranjera y fecha fuera del mes', async () => {
    const e = await escenario();
    await e.cargar('VENTA', [
      venta('V1', '1', 100),
      venta('V2', '2', 100),
      venta('V3', '5', 100),
      { ...venta('V4', '6', 0), 'Est. Comp': '2', 'Total CP': '0.00' },
      { ...venta('V5', '7', 100), Moneda: 'USD', 'Tipo Cambio': '3.750' },
      { ...venta('V6', '8', 100), 'Fecha de emisión': '28/08/2026' },
    ]);
    const lista = await e.lista('VENTA');
    const n = (num: string) => lista.filas.find((f: { numero: string }) => f.numero === num);
    expect(n('5').alertas.find((a: { codigo: string }) => a.codigo === 'CORRELATIVO').mensaje).toBe('Faltan los números 3 al 4 de la serie E001');
    expect(codigos(n('6'))).toContain('ANULADO');
    expect(n('7').alertas.find((a: { codigo: string }) => a.codigo === 'MONEDA_EXTRANJERA').mensaje).toMatch(/USD 118.00 × tipo de cambio 3.75 = S\/ 442.50/);
    expect(n('8').alertas.find((a: { codigo: string }) => a.codigo === 'FECHA_PERIODO').mensaje).toBe('Emitido el 28/08/2026, antes de este mes');
    expect(lista.filas.every((f: { estado: string }) => f.estado === 'CONTABILIZADA')).toBe(true);
  });

  it('compra con monto inusual, boleta sin crédito fiscal y RUC inválido', async () => {
    const e = await escenario();
    const prov = rucAleatorio();
    await e.cargar('COMPRA', [
      factura('C1', 'F001', '1', prov, 100), factura('C2', 'F001', '2', prov, 110), factura('C3', 'F001', '3', prov, 90),
      factura('C4', 'F001', '4', prov, 100), factura('C5', 'F001', '5', prov, 9000),
      { ...factura('C6', 'B001', '6', prov, 50), 'Tipo CP/Doc.': '03' },
      factura('C7', 'F009', '7', '20999000034', 10),
    ]);
    expect(codigos(await e.porDoc('COMPRA', 'F001-5'))).toContain('MONTO_INUSUAL');
    expect(codigos(await e.porDoc('COMPRA', 'B001-6'))).toContain('SIN_CREDITO');
    expect(codigos(await e.porDoc('COMPRA', 'F009-7'))).toContain('RUC_INVALIDO');
    expect(codigos(await e.porDoc('COMPRA', 'F001-1'))).toEqual([]);
  });
});

describe('revisión de compras (F08, RF-11 y RF-23)', () => {
  it('F08-01 a F08-04: contabilizar varias a la vez, excluir con motivo obligatorio y revertir', async () => {
    const e = await escenario();
    const prov = rucAleatorio();
    await e.cargar('COMPRA', Array.from({ length: 20 }, (_, i) => factura(`C${i}`, 'F001', String(i + 1), prov, 100 + i)));
    const ids = (await e.lista('COMPRA')).filas.map((f: { id: string }) => f.id);
    const r = await e.s.con('post', `${e.base}/comprobantes/decision`).send({ ids, estado: 'CONTABILIZADA' }).expect(201);
    expect(r.body).toMatchObject({ cambiados: 20, sinCambio: 0 });
    expect(r.body.anteriores.every((a: { estado: string }) => a.estado === 'POR_REVISAR')).toBe(true);
    const auditoria = await sql(`SELECT count(*)::int AS n FROM bitacora WHERE cliente_id = $1 AND evento = 'COMPROBANTE_CONTABILIZADO'`, [e.empresa.id]);
    expect(auditoria[0].n).toBe(20);

    const sinMotivo = await e.s.con('post', `${e.base}/comprobantes/decision`).send({ ids: [ids[0]], estado: 'EXCLUIDA' });
    expect(sinMotivo.status).toBe(400);
    expect(sinMotivo.body.errores[0]).toMatchObject({ campo: 'motivo', mensaje: 'Escribe el motivo de la exclusión' });

    await e.s.con('post', `${e.base}/comprobantes/decision`).send({ ids: [ids[0]], estado: 'EXCLUIDA', motivo: 'Combustible de un vehículo que no es de la empresa' }).expect(201);
    const lista = await e.lista('COMPRA');
    expect(lista.resumen.find((x: { estado: string }) => x.estado === 'EXCLUIDA').cantidad).toBe(1);
    expect(lista.totales.cantidad).toBe(19);
    const ficha = (await e.s.con('get', `${e.base}/comprobantes/${ids[0]}`)).body;
    expect(ficha).toMatchObject({ estado: 'EXCLUIDA', motivoExclusion: 'Combustible de un vehículo que no es de la empresa' });
    expect(ficha.decididoPor).toBeTruthy();

    await e.s.con('post', `${e.base}/comprobantes/decision`).send({ ids: [ids[0]], estado: 'POR_REVISAR' }).expect(201);
    const repetido = await e.s.con('post', `${e.base}/comprobantes/decision`).send({ ids: [ids[0]], estado: 'POR_REVISAR' });
    expect(repetido.body).toMatchObject({ cambiados: 0, sinCambio: 1 });
  });

  it('F08-05 y F08-07: eliminar deja una línea en la auditoría y al volver a traer de SIRE regresa «Por revisar»', async () => {
    const e = await escenario();
    const prov = rucAleatorio();
    const filas = [factura('C1', 'F001', '245', prov, 100), factura('C2', 'F001', '246', prov, 50)];
    await e.cargar('COMPRA', filas);
    const objetivo = await e.porDoc('COMPRA', 'F001-245');
    await e.s.con('post', `${e.base}/comprobantes/decision`).send({ ids: [objetivo.id], estado: 'CONTABILIZADA' }).expect(201);
    const sinConfirmar = await e.s.con('post', `${e.base}/comprobantes/eliminacion`).send({ ids: [objetivo.id] });
    expect(sinConfirmar.status).toBe(400);
    await e.s.con('post', `${e.base}/comprobantes/eliminacion`).send({ ids: [objetivo.id], confirmacion: 'ELIMINAR' }).expect(201);
    expect(await e.porDoc('COMPRA', 'F001-245')).toBeUndefined();
    const [linea] = await sql(`SELECT detalle FROM bitacora WHERE cliente_id = $1 AND evento = 'COMPROBANTE_ELIMINADO'`, [e.empresa.id]);
    expect(linea.detalle).toMatchObject({ car: `${prov}01F0010000000245`, ruc: prov, documento: 'F001-245', total: 118, estado: 'CONTABILIZADA' });

    await e.cargar('COMPRA', filas);
    expect((await e.porDoc('COMPRA', 'F001-245')).estado).toBe('POR_REVISAR');
  });

  it('F08-06: en un mes validado no se decide ni se elimina; en revisión solo el contador', async () => {
    const e = await escenario();
    await e.cargar('COMPRA', [factura('C1', 'F001', '1', rucAleatorio(), 100)]);
    const id = (await e.lista('COMPRA')).filas[0].id;
    await sql(`UPDATE periodo SET estado = 'EN_REVISION_HUMANA' WHERE cliente_id = $1`, [e.empresa.id]);
    const practicante = await e.s.con('post', `${e.base}/comprobantes/decision`).send({ ids: [id], estado: 'CONTABILIZADA' });
    expect(practicante.status).toBe(409);
    expect(practicante.body.mensaje).toMatch(/revisión del contador/);
    const c = await ingresar(app, contador);
    await c.con('post', `${e.base}/comprobantes/decision`).send({ ids: [id], estado: 'CONTABILIZADA' }).expect(201);
    await sql(`UPDATE periodo SET estado = 'VALIDADO' WHERE cliente_id = $1`, [e.empresa.id]);
    expect((await c.con('post', `${e.base}/comprobantes/eliminacion`).send({ ids: [id], confirmacion: 'ELIMINAR' })).status).toBe(409);
  });

  it('el administrador no decide sobre comprobantes y otro practicante no ve la empresa', async () => {
    const e = await escenario();
    await e.cargar('COMPRA', [factura('C1', 'F001', '1', rucAleatorio(), 100)]);
    const id = (await e.lista('COMPRA')).filas[0].id;
    const a = await ingresar(app, admin);
    expect((await a.con('post', `${e.base}/comprobantes/decision`).send({ ids: [id], estado: 'CONTABILIZADA' })).status).toBe(403);
    const otro = await ingresar(app, await crearUsuario(['PRACTICANTE']));
    expect((await otro.con('post', `${e.base}/comprobantes/eliminacion`).send({ ids: [id], confirmacion: 'ELIMINAR' })).status).toBe(403);
    // Un id de otra empresa no se puede colar en la decisión.
    const ajena = await escenario();
    await ajena.cargar('COMPRA', [factura('C1', 'F001', '1', rucAleatorio(), 100)]);
    const idAjeno = (await ajena.lista('COMPRA')).filas[0].id;
    expect((await e.s.con('post', `${e.base}/comprobantes/decision`).send({ ids: [id, idAjeno], estado: 'CONTABILIZADA' })).status).toBe(404);
  });
});

describe('revisión de ventas (F09, RF-12)', () => {
  it('F09-01 y F09-02: llegan contabilizadas y se desmarca una venta ajena con motivo', async () => {
    const e = await escenario();
    await e.cargar('VENTA', [venta('V1', '1', 100), venta('V2', '2', 200)]);
    const lista = await e.lista('VENTA');
    expect(lista.filas.every((f: { estado: string }) => f.estado === 'CONTABILIZADA')).toBe(true);
    await e.s.con('post', `${e.base}/comprobantes/decision`).send({ ids: [lista.filas[1].id], estado: 'EXCLUIDA', motivo: 'Venta que no es de la empresa' }).expect(201);
    const despues = await e.lista('VENTA');
    expect(despues.totales).toMatchObject({ cantidad: 1, importes: expect.objectContaining({ 'Total CP': 118 }) });
  });
});

describe('reglas versionadas (RF-09, RC-1)', () => {
  it('el administrador propone una versión, el contador la aprueba y las alertas nuevas apuntan a esa versión', async () => {
    const a = await ingresar(app, admin);
    const c = await ingresar(app, contador);
    const reglas = (await a.con('get', '/api/reglas')).body;
    const monto = reglas.find((r: { codigo: string }) => r.codigo === 'MONTO_INUSUAL');
    expect(monto.vigente).toMatchObject({ version: 1, severidad: 'MEDIA', parametros: { umbral: 10000, multiplo: 5, minimo_comprobantes: 5 } });

    const malo = await a.con('post', '/api/reglas/MONTO_INUSUAL/versiones').send({ severidad: 'ALTA', activa: true, parametros: { umbral: 500 }, motivo: 'Umbral para MYPE' });
    expect(malo.status).toBe(400);
    const p = await a.con('post', '/api/reglas/MONTO_INUSUAL/versiones')
      .send({ severidad: 'ALTA', activa: true, parametros: { umbral: 500, multiplo: 5, minimo_comprobantes: 5 }, motivo: 'Umbral para empresas MYPE del estudio' }).expect(201);
    expect(p.body.version).toBe(2);
    expect((await a.con('post', `/api/reglas/versiones/${p.body.id}/aprobacion`)).status).toBe(403);

    // Mientras no se aprueba, se sigue aplicando la versión 1.
    const e = await escenario();
    await e.cargar('COMPRA', [factura('C1', 'F001', '1', rucAleatorio(), 600)]);
    expect(codigos(await e.porDoc('COMPRA', 'F001-1'))).not.toContain('MONTO_INUSUAL');

    await c.con('post', `/api/reglas/versiones/${p.body.id}/aprobacion`).expect(201);
    await e.s.con('post', `${e.base}/alertas/evaluacion`).expect(201);
    const alerta = (await e.porDoc('COMPRA', 'F001-1')).alertas.find((x: { codigo: string }) => x.codigo === 'MONTO_INUSUAL');
    expect(alerta).toMatchObject({ version: 2, severidad: 'ALTA' });
    const despues = (await a.con('get', '/api/reglas')).body.find((r: { codigo: string }) => r.codigo === 'MONTO_INUSUAL');
    expect(despues.vigente.version).toBe(2);
    expect(despues.historial[0]).toMatchObject({ version: 1, estado: 'REEMPLAZADA' });
    expect(despues.historial[0].vigenteHasta).toBeTruthy();
    const eventos = await sql(`SELECT evento FROM bitacora WHERE detalle ->> 'codigo' = 'MONTO_INUSUAL' ORDER BY id`);
    expect(eventos.map((x: { evento: string }) => x.evento)).toEqual(['REGLA_PROPUESTA', 'REGLA_APROBADA']);

    // Se vuelve a la versión 1 de los parámetros para no afectar a las demás pruebas.
    const v3 = await c.con('post', '/api/reglas/MONTO_INUSUAL/versiones')
      .send({ severidad: 'MEDIA', activa: true, parametros: { umbral: 10000, multiplo: 5, minimo_comprobantes: 5 }, motivo: 'Se vuelve al umbral inicial' }).expect(201);
    await c.con('post', `/api/reglas/versiones/${v3.body.id}/aprobacion`).expect(201);
  });

  it('una regla desactivada deja de alertar y el practicante no puede proponer versiones', async () => {
    const c = await ingresar(app, contador);
    const p = await c.con('post', '/api/reglas/IGV_10/versiones').send({ severidad: 'INFO', activa: false, parametros: {}, motivo: 'Prueba de desactivación' }).expect(201);
    await c.con('post', `/api/reglas/versiones/${p.body.id}/aprobacion`).expect(201);
    const e = await escenario();
    await e.cargar('COMPRA', [{ ...factura('C1', 'F001', '1', rucAleatorio(), 100), 'IGV / IPM DG': '10.00', 'Total CP': '110.00' }]);
    expect(codigos(await e.porDoc('COMPRA', 'F001-1'))).not.toContain('IGV_10');
    expect((await e.s.con('post', '/api/reglas/IGV_10/versiones').send({ severidad: 'INFO', activa: true, parametros: {}, motivo: 'Intento de practicante' })).status).toBe(403);
    const v = await c.con('post', '/api/reglas/IGV_10/versiones').send({ severidad: 'INFO', activa: true, parametros: {}, motivo: 'Se reactiva' }).expect(201);
    await c.con('post', `/api/reglas/versiones/${v.body.id}/aprobacion`).expect(201);
  });

  it('proveedores observados: se agregan y retiran con bitácora; duplicados no', async () => {
    const c = await ingresar(app, contador);
    const ruc = rucAleatorio();
    await c.con('post', '/api/reglas/proveedores-observados').send({ ruc, condicion: 'NO HABIDO', fuente: 'Consulta RUC 19/11/2026' }).expect(201);
    expect((await c.con('post', '/api/reglas/proveedores-observados').send({ ruc, condicion: 'NO HABIDO', fuente: 'Otra' })).status).toBe(409);
    expect((await c.con('get', '/api/reglas/proveedores-observados')).body.find((p: { ruc: string }) => p.ruc === ruc)).toBeTruthy();
    await c.con('delete', `/api/reglas/proveedores-observados/${ruc}`).expect(200);
    const eventos = await sql(`SELECT evento FROM bitacora WHERE detalle ->> 'ruc' = $1 AND categoria = 'REGLA' ORDER BY id`, [ruc]);
    expect(eventos.map((x: { evento: string }) => x.evento)).toEqual(['PROVEEDOR_OBSERVADO_AGREGADO', 'PROVEEDOR_OBSERVADO_RETIRADO']);
  });
});
