import { test } from 'node:test';
import assert from 'node:assert/strict';
import { nombrePeriodo, periodoAAbrir, permisosDe, revisarContrasena, rucValido, tienePermiso } from './index';

test('RUC: dígito verificador', () => {
  assert.equal(rucValido('20999000011'), true);
  assert.equal(rucValido('20999000020'), true);
  assert.equal(rucValido('20999000038'), true);
  assert.equal(rucValido('20999000034'), false);
  assert.equal(rucValido('20999000022'), false);
  assert.equal(rucValido('2099900001'), false);
  assert.equal(rucValido('30999000011'), false);
});

test('permisos: la unión de Contador y Administrador', () => {
  const p = permisosDe(['CONTADOR', 'ADMINISTRADOR']);
  assert.ok(p.includes('usuarios.gestionar'));
  assert.ok(p.includes('periodo.validar'));
  assert.equal(tienePermiso(['PRACTICANTE'], 'periodo.validar'), false);
  assert.equal(tienePermiso(['PRACTICANTE'], 'credenciales.registrar'), false);
  assert.equal(tienePermiso(['ADMINISTRADOR'], 'datos.obtener'), false);
});

test('contraseña: longitud y comunes', () => {
  assert.notEqual(revisarContrasena('corta'), null);
  assert.notEqual(revisarContrasena('1234567890'), null);
  assert.notEqual(revisarContrasena('Contraseña123'), null);
  assert.notEqual(revisarContrasena('aaaaaaaaaaaa'), null);
  assert.equal(revisarContrasena('Libro-verde-27'), null);
});

test('periodo: nombre y mes que se abre el día 1', () => {
  assert.equal(nombrePeriodo('202607'), 'Julio 2026');
  assert.equal(periodoAAbrir(new Date(2026, 10, 1)), '202610');
  assert.equal(periodoAAbrir(new Date(2027, 0, 1)), '202612');
});

import { aCentimos, ErrorArchivoSire, leerArchivoSire } from './sire';

const CAB_VENTAS = 'Ruc,Razon Social,Periodo,CAR SUNAT,Fecha de emisión,Fecha Vcto/Pago,Tipo CP/Doc.,Serie del CDP,Nro CP o Doc. Nro Inicial (Rango),Nro Final (Rango),Tipo Doc Identidad,Nro Doc Identidad,Apellidos Nombres/ Razón Social,Valor Facturado Exportación,BI Gravada,Dscto BI,IGV / IPM,Dscto IGV / IPM,Mto Exonerado,Mto Inafecto,ISC,BI Grav IVAP,IVAP,ICBPER,Otros Tributos,Total CP,Moneda,Tipo Cambio,Fecha Emisión Doc Modificado,Tipo CP Modificado,Serie CP Modificado,Nro CP Modificado,ID Proyecto Operadores Atribución,Tipo de Nota,Est. Comp,Valor FOB Embarcado,Valor OP Gratuitas,Tipo Operación,DAM / CP,CLU';
const carVenta = (numero: string) => `2099900001103EB01${numero.padStart(10, '0')}`;
const venta = (numero: string, fecha = '02/09/2026', total = '500', bi = '423.73', igv = '76.27', car = carVenta(numero)) =>
  `20999000011,DEMO,202609,${car},${fecha},,03,EB01,${numero},,-,-,CLIENTE,0,${bi},0,${igv},0,0,0,0,0,0,0,0,${total},PEN,1.000,,,,,,,1,0,0,0101,,`;

test('SIRE: lee ventas CSV con BOM y convierte a céntimos', () => {
  const l = leerArchivoSire(`﻿${CAB_VENTAS}\n${venta('1')}\n${venta('2', '04/09/2026', '100.01', '84.75', '15.26')}\n`);
  assert.equal(l.registro, 'VENTA');
  assert.equal(l.formato, 'CSV');
  assert.equal(l.ruc, '20999000011');
  assert.equal(l.periodo, '202609');
  assert.equal(l.comprobantes.length, 2);
  assert.equal(l.comprobantes[1].total, 10001);
  assert.equal(l.comprobantes[1].igv, 1526);
  assert.equal(l.comprobantes[0].fechaEmision, '2026-09-02');
});

test('SIRE: el mismo contenido separado por | se lee igual (TXT)', () => {
  const txt = [CAB_VENTAS, venta('1')].map((x) => x.replace(/,/g, '|')).join('\n');
  const l = leerArchivoSire(txt);
  assert.equal(l.formato, 'TXT');
  assert.equal(l.comprobantes[0].baseGravada, 42373);
});

test('SIRE: filas inválidas van al reporte (con su CAR) y el resto se carga', () => {
  const l = leerArchivoSire([CAB_VENTAS, venta('1'), venta('1'), venta('3', '31/02/2026'), venta('4', undefined, undefined, undefined, undefined, ''), venta('5', '05/09/2026', 'abc')].join('\n'));
  assert.equal(l.filasLeidas, 5);
  assert.equal(l.comprobantes.length, 1);
  assert.deepEqual(l.errores.map((e) => e.fila), [3, 4, 5, 6]);
  assert.equal(l.errores[1].car, carVenta('3'));
  assert.equal(l.errores[2].car, undefined);
});

test('SIRE: formato desconocido y varias empresas se rechazan', () => {
  assert.throws(() => leerArchivoSire('a,b,c\n1,2,3'), ErrorArchivoSire);
  const otra = venta('2').replace('20999000011', '20999000020').replace(carVenta('2'), `2099900002003EB01${'2'.padStart(10, '0')}`);
  assert.throws(() => leerArchivoSire([CAB_VENTAS, venta('1'), otra].join('\n')), ErrorArchivoSire);
});

test('SIRE: una fila editada (serie, número o RUC distinto del CAR) no se carga', () => {
  const editada = venta('7').replace(',EB01,7,', ',EB02,7,');
  const l = leerArchivoSire([CAB_VENTAS, venta('1'), editada].join('\n'));
  assert.equal(l.comprobantes.length, 1);
  assert.match(l.errores[0].mensaje, /no coinciden con el CAR de SUNAT/);
});

test('SIRE: el total que no cuadra o que falta, y la moneda borrada con tipo de cambio, se rechazan', () => {
  const sinBase = venta('1', undefined, '500', '0');
  const sinTotal = venta('2', undefined, '');
  const sinMoneda = venta('3').replace(',PEN,1.000,', ',,3.442,');
  const l = leerArchivoSire([CAB_VENTAS, sinBase, sinTotal, sinMoneda, venta('4')].join('\n'));
  assert.equal(l.comprobantes.length, 1);
  assert.match(l.errores[0].mensaje, /no cuadra con la suma de sus importes/);
  assert.match(l.errores[1].mensaje, /falta el total/);
  assert.match(l.errores[2].mensaje, /falta la moneda/);
});

test('SIRE: sin la columna Moneda o sin RUC propio no se carga', () => {
  const sinColumna = [CAB_VENTAS, venta('1')].map((x) => x.split(',').filter((_, i) => i !== 26).join(','));
  assert.throws(() => leerArchivoSire(sinColumna.join('\n')), /falta la columna «Moneda»/);
  const sinRuc = venta('1').replace(/^20999000011,/, ',');
  assert.match(leerArchivoSire([CAB_VENTAS, sinRuc].join('\n')).errores[0].mensaje, /falta el RUC de la empresa/);
});

test('SIRE: acepta el CSV guardado por Excel (punto y coma, coma decimal, ceros perdidos, fecha d/mm, fila de totales)', () => {
  const excel = (x: string) => x.split(',').join(';');
  const fila = venta('8', '5/09/2026', 'TOTAL', 'BASE', 'IGV').split(',');
  fila[6] = '3';
  const conImportes = fila.join(';').replace('TOTAL', '1.180,50').replace('BASE', '1.000,42').replace(';IGV;', ';180,08;');
  const totales = ';;;;;;;;;;;;;0;1000.42;0;180.08;0;0;0;0;0;0;0;0;1180.50;;;;;;;;;;;;;';
  const l = leerArchivoSire([excel(CAB_VENTAS), conImportes, totales].join('\r\n'));
  assert.equal(l.errores.length, 0);
  assert.equal(l.comprobantes[0].tipoComprobante, '03');
  assert.equal(l.comprobantes[0].fechaEmision, '2026-09-05');
  assert.equal(l.comprobantes[0].total, 118050);
  assert.equal(l.avisos.length, 1);
  assert.match(l.avisos[0].mensaje, /fila de totales/);
});

test('SIRE: un CAR o un RUC que Excel dejó en notación científica se recupera si coincide; si no, se explica', () => {
  const car = `2099900001103000100${'9'.padStart(8, '0')}`;
  const numerico = venta('9', undefined, undefined, undefined, undefined, '2.09990E+26').replace(',EB01,', ',1,');
  const l = leerArchivoSire([CAB_VENTAS, numerico].join('\n'));
  assert.equal(l.comprobantes[0]?.car, car);
  assert.equal(l.comprobantes[0].serie, '0001');
  const mal = venta('9', undefined, undefined, undefined, undefined, '3.1E+26').replace(',EB01,', ',1,');
  assert.match(leerArchivoSire([CAB_VENTAS, mal].join('\n')).errores[0].mensaje, /notación científica/);
});

test('céntimos sin errores de redondeo', () => {
  assert.equal(aCentimos('6.1'), 610);
  assert.equal(aCentimos('1,378.98'), 137898);
  assert.equal(aCentimos('-4.80'), -480);
  assert.equal(aCentimos(''), 0);
  assert.equal(aCentimos('1.234,56', true), 123456);
  assert.equal(aCentimos('12,5', true), 1250);
  assert.equal(aCentimos('12.5', true), 1250);
});

import { calcularLiquidacion, compararConSunat, MANUALES_VACIOS, redondearEntero, type EntradaLiquidacion } from './liquidacion';

const entradaVacia = (): EntradaLiquidacion => ({
  ventas: { baseGravada: 0, ncAnterioresBase: 0, ncAnterioresIgv: 0, noGravadas: 0, exportacion: 0 },
  compras: { dgBase: 0, especialBase: 0, especialIgv: 0, dgngBase: 0, dngBase: 0, noGravadas: 0, importacionDgBase: 0, importacionDgIgv: 0, importacionDgngBase: 0, importacionDgngIgv: 0, importacionDngBase: 0 },
  prorrata: null,
  manuales: { ...MANUALES_VACIOS },
});

test('liquidación: casilla 100 de S/ 10,000 da 101 de S/ 1,800 (CP-RF13-01)', () => {
  const e = entradaVacia();
  e.ventas.baseGravada = 10000;
  assert.equal(calcularLiquidacion(e).casillas['101'], 1800);
});

test('liquidación: 140 = 2,000 con saldo anterior 1,588 da 184 = 412 (CP-RF13-02)', () => {
  const e = entradaVacia();
  e.ventas.baseGravada = 20000;
  e.compras.dgBase = 8888.89;
  e.manuales.saldoFavorAnterior = 1588;
  const r = calcularLiquidacion(e);
  assert.equal(r.casillas['140'], 2000);
  assert.equal(r.casillas['184'], 412);
  assert.equal(r.saldoFavorSiguiente, 0);
});

test('liquidación: Renta RER de 301 = S/ 10,000 es S/ 150 (CP-RF13-03)', () => {
  const e = entradaVacia();
  e.ventas.baseGravada = 10000;
  const r = calcularLiquidacion(e);
  assert.equal(r.casillas['301'], 10000);
  assert.equal(r.casillas['312'], 150);
  assert.equal(r.casillas['304'], 150);
});

test('liquidación: saldo a favor, percepciones y redondeo por casilla', () => {
  const e = entradaVacia();
  e.ventas.baseGravada = 1000.4;
  e.compras.dgBase = 5000.5;
  e.manuales.saldoFavorAnterior = 100;
  const r = calcularLiquidacion(e);
  assert.equal(r.casillas['100'], 1000);
  assert.equal(r.casillas['108'], 900);
  assert.equal(r.casillas['140'], -720);
  assert.equal(r.casillas['184'], 0);
  assert.equal(r.saldoFavorSiguiente, 820);
  const p = entradaVacia();
  p.ventas.baseGravada = 10000;
  p.manuales.percepcionesMes = 500;
  p.manuales.retencionesMes = 2000;
  assert.equal(calcularLiquidacion(p).casillas['188'], 0);
  assert.equal(redondearEntero(2.5), 3);
  assert.equal(redondearEntero(-2.5), -3);
});

test('liquidación: compras comunes sin 12 meses de ventas no dan crédito y avisan', () => {
  const e = entradaVacia();
  e.compras.dgngBase = 1000;
  const sin = calcularLiquidacion(e);
  assert.equal(sin.casillas['111'], 0);
  assert.equal(sin.alertas.length, 1);
  e.prorrata = 0.5;
  assert.equal(calcularLiquidacion(e).casillas['111'], 90);
});

test('liquidación: diferencia con SUNAT mayor a S/ 1 es crítica; hasta S/ 1 no (CP-RF13-04)', () => {
  const cmp = compararConSunat({ 101: 1800, 108: 900 }, { 101: 1798, 108: 899 });
  assert.deepEqual(cmp.map((x) => [x.codigo, x.diferencia, x.critica]), [['101', 2, true], ['108', 1, false]]);
});

import { esquemaCrearEmpresa, revisarTexto } from './esquemas';

test('textos: acepta nombres reales con signos comunes y rechaza los hechos de símbolos', () => {
  for (const ok of ['M&M S.A.C.', 'COMERCIAL ANDINA DEMO S.A.C.', "D'ONOFRIO E.I.R.L.", 'Peña & Asociados (Lima) S.R.L.', 'Av. Arequipa N° 123 - Lince', 'José Ñique Pérez']) {
    assert.equal(revisarTexto(ok), null, ok);
  }
  assert.match(revisarTexto('&$&%$&%$&%$&')!, /dos letras/);
  assert.match(revisarTexto('Empresa &$&% S.A.C.')!, /3 símbolos seguidos/);
  assert.match(revisarTexto('A.B.$.%.&.(.)')!, /demasiados símbolos|seguidos/);
  assert.match(revisarTexto('Empresa <script>')!, /< >/);
  assert.match(revisarTexto('Empresa\u200BDemo S.A.C.')!, /invisibles/);
  assert.match(revisarTexto('Empresa\u00ADDemo S.A.C.')!, /invisibles/);
  assert.match(revisarTexto('Empresa\u202EDemo S.A.C.')!, /invisibles/);
});

test('textos: la razón social se limpia de espacios repetidos y tiene un máximo de 150 caracteres', () => {
  const ok = esquemaCrearEmpresa.safeParse({ ruc: '20999000011', razonSocial: '  COMERCIAL   ANDINA  S.A.C. ' });
  assert.equal(ok.success && ok.data.razonSocial, 'COMERCIAL ANDINA S.A.C.');
  assert.equal(esquemaCrearEmpresa.safeParse({ ruc: '20999000011', razonSocial: 'A'.repeat(151) }).success, false);
  assert.equal(esquemaCrearEmpresa.safeParse({ ruc: '20999000011', razonSocial: '&$&%$&%$&%$&%$&%$&' }).success, false);
});
