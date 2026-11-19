// A13 · Normalización y mapeo de datos RER (RF-08, RF-26). Casos F10-01 a F10-03 del Plan QA y
// casos especiales que no traen los archivos de setiembre: notas de crédito, descuentos, IGV 10 % y RUC inválido.
import { INestApplication } from '@nestjs/common';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { conCar, crearApp, crearEmpresa, crearUsuario, ingresar, rucAleatorio, sql } from './apoyo';

let app: INestApplication;
let adminId: string;
const DATOS = path.join(__dirname, 'datos');
const cabecera = (archivo: string) => readFileSync(path.join(DATOS, archivo), 'utf8').replace(/^﻿/, '').split('\n')[0].split(',');
const CAB_COMPRAS = cabecera('COMPRAS_RCE_202609_anonimizado.csv');
const CAB_VENTAS = cabecera('VENTAS_RVIE_202609_anonimizado.csv');

/** Arma una fila con la cabecera de SIRE: lo que no se indica queda vacío o en 0, como en la propuesta. */
function fila(cab: string[], valores: Record<string, string>): string {
  return cab.map((c) => valores[c] ?? (/^(BI|IGV|Valor|Mto|ISC|ICBPER|Otros|Dscto|IVAP)/.test(c) ? '0.00' : '')).join(',');
}

beforeAll(async () => {
  app = await crearApp();
  adminId = (await crearUsuario(['ADMINISTRADOR'])).id;
});
afterAll(async () => {
  await app.close();
});

async function cargar(registro: 'COMPRA' | 'VENTA', filas: (ruc: string) => string[]) {
  const practicante = await crearUsuario(['PRACTICANTE']);
  const empresa = await crearEmpresa(adminId, practicante.id);
  await sql(`INSERT INTO periodo (cliente_id, anio_mes, creado_por) VALUES ($1, '202609', $2)`, [empresa.id, adminId]);
  const s = await ingresar(app, practicante);
  const base = `/api/empresas/${empresa.id}/periodos/202609`;
  const cab = registro === 'COMPRA' ? CAB_COMPRAS : CAB_VENTAS;
  const contenido = Buffer.from([cab.join(','), ...filas(empresa.ruc)].join('\n'));
  const previa = await s.con('post', `${base}/importaciones`).field('registro', registro).attach('archivo', contenido, 'propuesta.csv');
  expect(previa.body.errores).toEqual([]);
  await s.con('post', `${base}/importaciones/${previa.body.loteId}/aplicacion`).expect(201);
  const consulta = async (serie: string, numero: string) =>
    (await sql(`SELECT * FROM comprobante WHERE cliente_id = $1 AND serie = $2 AND numero = $3`, [empresa.id, serie, numero]))[0];
  return { empresa, s, base, consulta };
}

const compra = (ruc: string, v: Record<string, string>) =>
  fila(CAB_COMPRAS, conCar('COMPRA', ruc, { RUC: ruc, 'Apellidos y Nombres o Razón social': 'DEMO', Periodo: '202609', 'Fecha de emisión': '10/09/2026', Moneda: 'PEN', 'Tipo de Cambio': '1.000', 'Tipo Doc Identidad': '6', 'Est. Comp.': '1', ...v }));
const venta = (ruc: string, v: Record<string, string>) =>
  fila(CAB_VENTAS, conCar('VENTA', ruc, { Ruc: ruc, 'Razon Social': 'DEMO', Periodo: '202609', 'Fecha de emisión': '10/09/2026', Moneda: 'PEN', 'Tipo Cambio': '1.000', 'Est. Comp': '1', ...v }));

describe('compras normalizadas', () => {
  const proveedor = rucAleatorio();
  it('desglosa la base e IGV por destino, enlaza la nota de crédito con su factura y la deja en negativo', async () => {
    const { consulta, s, base } = await cargar('COMPRA', (ruc) => [
      compra(ruc, { 'CAR SUNAT': 'C1', 'Tipo CP/Doc.': '01', 'Serie del CDP': 'f001', 'Nro CP o Doc. Nro Inicial (Rango)': '120', 'Nro Doc Identidad': proveedor,
        'Apellidos Nombres/ Razón  Social': 'PROVEEDOR DEMO S.A.C.', 'BI Gravado DG': '1000.00', 'IGV / IPM DG': '180.00', 'BI Gravado DGNG': '100.00', 'IGV / IPM DGNG': '18.00', 'Total CP': '1298.00' }),
      compra(ruc, { 'CAR SUNAT': 'C2', 'Tipo CP/Doc.': '07', 'Serie del CDP': 'F001', 'Nro CP o Doc. Nro Inicial (Rango)': '9', 'Nro Doc Identidad': proveedor,
        'BI Gravado DG': '100.00', 'IGV / IPM DG': '18.00', 'Total CP': '118.00', 'Fecha Emisión Doc Modificado': '10/09/2026', 'Tipo CP Modificado': '01',
        'Serie CP Modificado': 'F001', 'Nro CP Modificado': '00000120' }),
    ]);
    const factura = await consulta('F001', '120');
    expect([factura.base_dg, factura.igv_dg, factura.base_dgng, factura.igv_dgng, factura.base_gravada, factura.igv]).toEqual(['1000.00', '180.00', '100.00', '18.00', '1100.00', '198.00']);
    expect(factura.ruc_contraparte_valido).toBe(true);
    const nota = await consulta('F001', '9');
    expect([nota.base_dg, nota.igv_dg, nota.total]).toEqual(['-100.00', '-18.00', '-118.00']);
    expect(nota.comprobante_referencia_id).toBe(factura.id);

    const ficha = await s.con('get', `${base}/comprobantes/${nota.id}`);
    expect(ficha.body).toMatchObject({ tipoNombre: 'Nota de crédito', referencia: { serie: 'F001', numero: '120' }, lote: { origen: 'ARCHIVO', archivo: 'propuesta.csv' } });
    expect(ficha.body.datosOrigen['CAR SUNAT']).toMatch(/^\d{11}07F0010000000009$/);
    const lista = await s.con('get', `${base}/comprobantes?registro=COMPRA`);
    expect(lista.body.filas.map((f: { tipoNombre: string }) => f.tipoNombre).sort()).toEqual(['Factura', 'Nota de crédito']);
    expect(lista.body.totales).toEqual({ cantidad: 2, importes: expect.objectContaining({ 'BI Gravado DG': 900, 'IGV / IPM DG': 162, 'BI Gravado DGNG': 100, 'Total CP': 1180 }) });
  });

  it('F10-01, F10-02 y F10-03: courier, DUA y factura en dólares en soles con el tipo de cambio de SIRE', async () => {
    const { consulta, s, base } = await cargar('COMPRA', (ruc) => [
      compra(ruc, { 'CAR SUNAT': 'C1', 'Tipo CP/Doc.': '53', 'Serie del CDP': '235', Año: '2026', 'Nro CP o Doc. Nro Inicial (Rango)': '11111111', 'Tipo Doc Identidad': '0', 'Nro Doc Identidad': '0',
        'Valor Adq. NG': '404.63', 'Total CP': '404.63', Moneda: 'USD', 'Tipo de Cambio': '3.408' }),
      compra(ruc, { 'CAR SUNAT': 'C2', 'Tipo CP/Doc.': '50', 'Serie del CDP': '118', Año: '2026', 'Nro CP o Doc. Nro Inicial (Rango)': '22222', 'Nro Doc Identidad': proveedor,
        'BI Gravado DG': '1000.00', 'IGV / IPM DG': '180.00', 'Total CP': '1180.00', Moneda: 'USD', 'Tipo de Cambio': '3.400' }),
      compra(ruc, { 'CAR SUNAT': 'C3', 'Tipo CP/Doc.': '01', 'Serie del CDP': 'F002', 'Nro CP o Doc. Nro Inicial (Rango)': '33', 'Nro Doc Identidad': proveedor,
        'BI Gravado DG': '250.00', 'IGV / IPM DG': '45.00', 'Total CP': '295.00', Moneda: 'USD', 'Tipo de Cambio': '3.750' }),
    ]);
    const courier = await consulta('235', '11111111');
    expect([courier.no_gravado, courier.total, courier.importe_original, courier.es_importacion]).toEqual(['1378.98', '1378.98', '404.63', true]);
    const dua = await consulta('118', '22222');
    expect([dua.base_dg, dua.igv_dg, dua.total, dua.es_importacion]).toEqual(['3400.00', '612.00', '4012.00', true]);
    const factura = await consulta('F002', '33');
    expect([factura.base_dg, factura.igv_dg, factura.total, factura.importe_original, factura.es_importacion]).toEqual(['937.50', '168.75', '1106.25', '295.00', false]);

    // Vista resumida: las celdas muestran lo que trae SIRE (en dólares) y la fila de totales suma en soles.
    const lista = await s.con('get', `${base}/comprobantes?registro=COMPRA`);
    expect(lista.body.columnas.map((c: { nombre: string }) => c.nombre)).toEqual([
      'RUC', 'Apellidos y Nombres o Razón social', 'Fecha de emisión', 'Fecha Vcto/Pago', 'BI Gravado DG', 'IGV / IPM DG',
      'BI Gravado DGNG', 'IGV / IPM DGNG', 'BI Gravado DNG', 'IGV / IPM DNG', 'Valor Adq. NG', 'ISC', 'ICBPER', 'Otros Trib/Cargos', 'Total CP', 'Moneda',
    ]);
    const filaCourier = lista.body.filas.find((f: { tipo: string }) => f.tipo === '53');
    expect(filaCourier.sire).toMatchObject({ 'Valor Adq. NG': '404.63', 'Total CP': '404.63', Moneda: 'USD' });
    expect(filaCourier.origen).toBe('ARCHIVO');
    expect(lista.body.totales.importes).toMatchObject({ 'BI Gravado DG': 4337.5, 'IGV / IPM DG': 780.75, 'Valor Adq. NG': 1378.98, 'Total CP': 6497.23 });

    // «Todos» no suma los excluidos; la pestaña de excluidos sí los suma, como dato informativo.
    await sql(`UPDATE comprobante SET estado_revision = 'EXCLUIDA', motivo_exclusion = 'Prueba' WHERE id = $1`, [courier.id]);
    const sinExcluidos = await s.con('get', `${base}/comprobantes?registro=COMPRA`);
    expect([sinExcluidos.body.totalFilas, sinExcluidos.body.totales.cantidad, sinExcluidos.body.totales.importes['Total CP']]).toEqual([3, 2, 5118.25]);
    const excluidos = await s.con('get', `${base}/comprobantes?registro=COMPRA&estado=EXCLUIDA`);
    expect(excluidos.body.totales).toEqual({ cantidad: 1, importes: expect.objectContaining({ 'Total CP': 1378.98 }) });
  });

  it('marca el RUC de proveedor con dígito verificador inválido para que la regla lo alerte', async () => {
    const { consulta } = await cargar('COMPRA', (ruc) => [
      compra(ruc, { 'CAR SUNAT': 'C1', 'Tipo CP/Doc.': '01', 'Serie del CDP': 'F001', 'Nro CP o Doc. Nro Inicial (Rango)': '1', 'Nro Doc Identidad': '20999000034',
        'BI Gravado DG': '10.00', 'IGV / IPM DG': '1.80', 'Total CP': '11.80' }),
    ]);
    expect((await consulta('F001', '1')).ruc_contraparte_valido).toBe(false);
  });
});

describe('ventas normalizadas', () => {
  it('resta los descuentos, separa exportación, exonerado e inafecto y detecta el IGV de 10 %', async () => {
    const { consulta } = await cargar('VENTA', (ruc) => [
      venta(ruc, { 'CAR SUNAT': 'V1', 'Tipo CP/Doc.': '01', 'Serie del CDP': 'E001', 'Nro CP o Doc. Nro Inicial (Rango)': '1', 'Tipo Doc Identidad': '6', 'Nro Doc Identidad': rucAleatorio(),
        'BI Gravada': '1000', 'Dscto BI': '100', 'IGV / IPM': '180', 'Dscto IGV / IPM': '18', 'Mto Exonerado': '50', 'Mto Inafecto': '20', 'Total CP': '1132' }),
      venta(ruc, { 'CAR SUNAT': 'V2', 'Tipo CP/Doc.': '03', 'Serie del CDP': 'B001', 'Nro CP o Doc. Nro Inicial (Rango)': '2', 'Tipo Doc Identidad': '-', 'Nro Doc Identidad': '-',
        'BI Gravada': '100', 'IGV / IPM': '10', 'Total CP': '110' }),
      venta(ruc, { 'CAR SUNAT': 'V3', 'Tipo CP/Doc.': '01', 'Serie del CDP': 'E001', 'Nro CP o Doc. Nro Inicial (Rango)': '3', 'Tipo Doc Identidad': '0', 'Nro Doc Identidad': 'EXT-123',
        'Valor Facturado Exportación': '500', 'Total CP': '500' }),
    ]);
    const f = await consulta('E001', '1');
    expect([f.base_gravada, f.igv, f.exonerado, f.inafecto, f.no_gravado, f.tasa_igv]).toEqual(['900.00', '162.00', '50.00', '20.00', '70.00', '18.00']);
    const b = await consulta('B001', '2');
    expect(b.tasa_igv).toBe('10.00');
    expect(b.ruc_contraparte_valido).toBeNull();
    const e = await consulta('E001', '3');
    expect([e.valor_exportacion, e.no_gravado, e.base_gravada]).toEqual(['500.00', '500.00', '0.00']);
  });

  it('el desglose también queda protegido: no se puede modificar', async () => {
    const { empresa } = await cargar('VENTA', (ruc) => [
      venta(ruc, { 'CAR SUNAT': 'V1', 'Tipo CP/Doc.': '03', 'Serie del CDP': 'B001', 'Nro CP o Doc. Nro Inicial (Rango)': '1', 'BI Gravada': '10', 'IGV / IPM': '1.8', 'Total CP': '11.8' }),
    ]);
    await expect(sql(`UPDATE comprobante SET exonerado = 1 WHERE cliente_id = $1`, [empresa.id])).rejects.toThrow(/no se pueden modificar/);
  });
});
