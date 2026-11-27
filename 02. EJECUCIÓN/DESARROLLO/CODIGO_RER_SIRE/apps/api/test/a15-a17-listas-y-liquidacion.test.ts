// A15 y A16 · Listas de compras y ventas RER en Excel (RF-25) y notas de crédito enlazadas.
// A17 · Liquidación del FV 621 (RF-13) y contraste con SUNAT (RF-14). R19 · aviso al enviar con compras por revisar.
import { INestApplication } from '@nestjs/common';
import AdmZip from 'adm-zip';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { conCar, crearApp, crearEmpresa, crearUsuario, eventos, ingresar, rucAleatorio, sql, type UsuarioPrueba } from './apoyo';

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

const compra = (car: string, serie: string, numero: string, base: number) => ({
  'CAR SUNAT': car, 'Tipo CP/Doc.': '01', 'Serie del CDP': serie, 'Nro CP o Doc. Nro Inicial (Rango)': numero, 'Nro Doc Identidad': rucAleatorio(),
  'Apellidos Nombres/ Razón  Social': `PROVEEDOR ${numero}`,
  'BI Gravado DG': base.toFixed(2), 'IGV / IPM DG': (base * 0.18).toFixed(2), 'Total CP': (base * 1.18).toFixed(2),
});
const venta = (car: string, numero: string, base: number, extra: Record<string, string> = {}) => ({
  'CAR SUNAT': car, 'Tipo CP/Doc.': '01', 'Serie del CDP': 'E001', 'Nro CP o Doc. Nro Inicial (Rango)': numero, 'Nro Doc Identidad': rucAleatorio(),
  'BI Gravada': base.toFixed(2), 'IGV / IPM': (base * 0.18).toFixed(2), 'Total CP': (base * 1.18).toFixed(2), ...extra,
});
const notaCredito = (car: string, numero: string, base: number, modifica: string, fecha: string) => ({
  ...venta(car, numero, -base), 'Tipo CP/Doc.': '07', 'Serie del CDP': 'E001',
  'Tipo CP Modificado': '01', 'Serie CP Modificado': 'E001', 'Nro CP Modificado': modifica, 'Fecha Emisión Doc Modificado': fecha,
});

beforeAll(async () => {
  app = await crearApp();
  admin = await crearUsuario(['ADMINISTRADOR']);
  contador = await crearUsuario(['CONTADOR'], { totp: true });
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
  const cargar = async (registro: Registro, filas: Array<Record<string, string>>) => {
    const contenido = Buffer.from([CAB[registro].join(','), ...filas.map((v) => fila(registro, empresa.ruc, v))].join('\n'));
    const previa = await s.con('post', `${base}/importaciones`).field('registro', registro).attach('archivo', contenido, `${registro}-${Math.random()}.csv`);
    expect(previa.body.errores).toEqual([]);
    await s.con('post', `${base}/importaciones/${previa.body.loteId}/aplicacion`).expect(201);
  };
  const lista = async (registro: Registro) => (await s.con('get', `${base}/comprobantes?registro=${registro}&porPagina=200`)).body;
  const ids = async (registro: Registro) => (await lista(registro)).filas.map((f: { id: string }) => f.id);
  return { practicante, empresa, s, base, cargar, lista, ids };
}

const binario = (res: any, fin: (e: Error | null, b: Buffer) => void) => {
  const partes: Buffer[] = [];
  res.on('data', (p: Buffer) => partes.push(p));
  res.on('end', () => fin(null, Buffer.concat(partes)));
};
const hoja = (libro: Buffer, n = 1) => new AdmZip(libro).readAsText(`xl/worksheets/sheet${n}.xml`);

describe('A15 · compras RER en Excel (RF-25)', () => {
  it('exporta las compras contabilizadas y las excluidas con su motivo, y lo deja en la bitácora', async () => {
    const e = await escenario();
    await e.cargar('COMPRA', [compra('C1', 'F001', '1', 1000), compra('C2', 'F001', '2', 500), compra('C3', 'F001', '3', 200)]);
    const [a, b, c] = await e.ids('COMPRA');
    await e.s.con('post', `${e.base}/comprobantes/decision`).send({ ids: [a, b], estado: 'CONTABILIZADA' }).expect(201);
    await e.s.con('post', `${e.base}/comprobantes/decision`).send({ ids: [c], estado: 'EXCLUIDA', motivo: 'Gasto personal del dueño' }).expect(201);

    const r = await e.s.con('get', `${e.base}/exportacion?registro=COMPRA&estado=CONTABILIZADA`).buffer(true).parse(binario).expect(200);
    expect(r.headers['content-type']).toMatch(/spreadsheetml/);
    expect(r.headers['content-disposition']).toMatch(/Compras_contabilizadas_\d{11}_202609\.xlsx/);
    const contabilizadas = hoja(r.body);
    expect(contabilizadas).toMatch(/PROVEEDOR 1/);
    expect(contabilizadas).toMatch(/PROVEEDOR 2/);
    expect(contabilizadas).not.toMatch(/PROVEEDOR 3/);
    expect(contabilizadas).toMatch(/<v>1500<\/v>/);
    expect(hoja(r.body, 2)).toMatch(/Contabilizada/);

    const ex = await e.s.con('get', `${e.base}/exportacion?registro=COMPRA&estado=EXCLUIDA`).buffer(true).parse(binario).expect(200);
    expect(hoja(ex.body)).toMatch(/Gasto personal del dueño/);
    expect((await eventos(e.practicante.id, 'LISTA_EXPORTADA')).length).toBe(2);
  });

  it('RNF-03 caso 3: otro practicante no puede exportar una empresa ajena; el administrador tampoco exporta', async () => {
    const e = await escenario();
    const otro = await ingresar(app, await crearUsuario(['PRACTICANTE']));
    await otro.con('get', `${e.base}/exportacion?registro=COMPRA`).expect(403);
    const adm = await ingresar(app, admin);
    await adm.con('get', `${e.base}/exportacion?registro=COMPRA`).expect(403);
  });
});

describe('A16 · ventas RER con notas de crédito enlazadas', () => {
  it('la lista y el Excel muestran a qué comprobante modifica cada nota de crédito', async () => {
    const e = await escenario();
    await e.cargar('VENTA', [venta('V1', '1', 1000), notaCredito('V2', '2', 100, '1', '10/09/2026'), notaCredito('V3', '3', 50, '99', '15/08/2026')]);
    const filas = (await e.lista('VENTA')).filas;
    const nc = (n: string) => filas.find((f: { numero: string }) => f.numero === n).modifica;
    expect(nc('2')).toEqual({ documento: 'E001-1', enSistema: true });
    expect(nc('3')).toEqual({ documento: 'E001-99', enSistema: false });
    const r = await e.s.con('get', `${e.base}/exportacion?registro=VENTA`).buffer(true).parse(binario).expect(200);
    expect(hoja(r.body)).toMatch(/E001-1</);
  });
});

describe('A17 · liquidación del FV 621 (RF-13 y RF-14)', () => {
  it('calcula IGV y Renta RER con las contabilizadas; las por revisar no cuentan y se avisa', async () => {
    const e = await escenario();
    await e.cargar('VENTA', [venta('V1', '1', 10000), notaCredito('V2', '2', 1000, '77', '20/08/2026')]);
    await e.cargar('COMPRA', [compra('C1', 'F001', '1', 5000), compra('C2', 'F001', '2', 800)]);
    const [c1] = await e.ids('COMPRA');
    await e.s.con('post', `${e.base}/comprobantes/decision`).send({ ids: [c1], estado: 'CONTABILIZADA' }).expect(201);
    const l = (await e.s.con('get', `${e.base}/liquidacion`).expect(200)).body;
    const v = (codigo: string) => l.casillas.find((x: { codigo: string }) => x.codigo === codigo).valor;
    expect([v('100'), v('101'), v('102'), v('103'), v('131')]).toEqual([10000, 1800, 1000, 180, 1620]);
    expect([v('107'), v('108'), v('178'), v('140'), v('184')]).toEqual([5000, 900, 900, 720, 720]);
    expect([v('301'), v('312'), v('304')]).toEqual([9000, 135, 135]);
    expect(l.alertas[0]).toMatch(/1 compra «Por revisar»/);
    expect(l.conteo).toMatchObject({ compras: 1, ventas: 2, comprasPorRevisar: 1 });
  });

  it('guarda el saldo anterior y lo de SUNAT; más de S/ 1 de diferencia impide validar (RC-01)', async () => {
    const e = await escenario();
    await e.cargar('VENTA', [venta('V1', '1', 10000)]);
    const manuales = { saldoFavorAnterior: 1000, percepcionesMes: 0, percepcionesAnteriores: 0, retencionesMes: 0, retencionesAnteriores: 0, pagosPrevios: 0, intereses: 0 };
    const g = await e.s.con('put', `${e.base}/liquidacion`).send({ manuales, sunat: { 101: 1800, 184: 790 } }).expect(200);
    const casilla = (codigo: string) => g.body.casillas.find((x: { codigo: string }) => x.codigo === codigo);
    expect(casilla('184')).toMatchObject({ valor: 800, sunat: 790, diferencia: 10, critica: true });
    expect(casilla('101')).toMatchObject({ valor: 1800, sunat: 1800, critica: false });
    expect(g.body.criticas).toBe(1);
    expect((await eventos(e.practicante.id, 'LIQUIDACION_GUARDADA')).length).toBe(1);

    await e.s.con('post', `${e.base}/transiciones`).send({ hacia: 'EN_REVISION_HUMANA' }).expect(201);
    await e.s.con('put', `${e.base}/liquidacion`).send({ manuales, sunat: { 184: 800 } }).expect(403);
    const c = await ingresar(app, contador);
    const bloqueo = await c.con('post', `${e.base}/transiciones`).send({ hacia: 'VALIDADO' });
    expect(bloqueo.status).toBe(409);
    expect(bloqueo.body).toMatchObject({ codigo: 'DISCREPANCIAS_SUNAT', discrepancias: 1 });
    await c.con('put', `${e.base}/liquidacion`).send({ manuales, sunat: { 101: 1800, 184: 800.6 } }).expect(200);
    await c.con('post', `${e.base}/transiciones`).send({ hacia: 'VALIDADO' }).expect(201);
    const cerrada = await c.con('put', `${e.base}/liquidacion`).send({ manuales, sunat: {} });
    expect(cerrada.status).toBe(409);
  });

  it('rechaza importes negativos en los datos que ingresa la persona', async () => {
    const e = await escenario();
    const r = await e.s.con('put', `${e.base}/liquidacion`).send({
      manuales: { saldoFavorAnterior: -5, percepcionesMes: 0, percepcionesAnteriores: 0, retencionesMes: 0, retencionesAnteriores: 0, pagosPrevios: 0, intereses: 0 }, sunat: {},
    });
    expect(r.status).toBe(400);
  });
});

describe('R19 · enviar a revisión con compras por revisar (MJ-01)', () => {
  it('avisa con la cantidad y solo envía si se confirma con un motivo; queda en la bitácora', async () => {
    const e = await escenario();
    await e.cargar('COMPRA', [compra('C1', 'F001', '1', 100), compra('C2', 'F001', '2', 100)]);
    const aviso = await e.s.con('post', `${e.base}/transiciones`).send({ hacia: 'EN_REVISION_HUMANA' });
    expect(aviso.status).toBe(409);
    expect(aviso.body).toMatchObject({ codigo: 'COMPRAS_POR_REVISAR', pendientes: 2 });
    expect(aviso.body.mensaje).toMatch(/Quedan 2 compras «Por revisar»/);
    await e.s.con('post', `${e.base}/transiciones`).send({ hacia: 'EN_REVISION_HUMANA', confirmarPendientes: true }).expect(400);
    await e.s.con('post', `${e.base}/transiciones`).send({ hacia: 'EN_REVISION_HUMANA', confirmarPendientes: true, motivo: 'El cliente enviará hoy las facturas que faltan' }).expect(201);
    const [ev] = await eventos(e.practicante.id, 'ENVIO_CON_PENDIENTES');
    expect(ev.detalle).toMatchObject({ compras_por_revisar: 2, motivo: 'El cliente enviará hoy las facturas que faltan' });
  });
});
