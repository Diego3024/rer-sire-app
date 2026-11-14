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
const venta = (car: string, fecha = '02/09/2026', total = '500', bi = '423.73', igv = '76.27') =>
  `20999000011,DEMO,202609,${car},${fecha},,03,EB01,34,,-,-,CLIENTE,0,${bi},0,${igv},0,0,0,0,0,0,0,0,${total},PEN,1.000,,,,,,,1,0,0,0101,,`;

test('SIRE: lee ventas CSV con BOM y convierte a céntimos', () => {
  const l = leerArchivoSire(`﻿${CAB_VENTAS}\n${venta('A1')}\n${venta('A2', '04/09/2026', '100.01', '84.75', '15.26')}\n`);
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
  const txt = [CAB_VENTAS, venta('A1')].map((x) => x.replace(/,/g, '|')).join('\n');
  const l = leerArchivoSire(txt);
  assert.equal(l.formato, 'TXT');
  assert.equal(l.comprobantes[0].baseGravada, 42373);
});

test('SIRE: filas inválidas van al reporte y el resto se carga', () => {
  const l = leerArchivoSire([CAB_VENTAS, venta('A1'), venta('A1'), venta('A3', '31/02/2026'), venta(''), venta('A5', '05/09/2026', 'abc')].join('\n'));
  assert.equal(l.filasLeidas, 5);
  assert.equal(l.comprobantes.length, 1);
  assert.deepEqual(l.errores.map((e) => e.fila), [3, 4, 5, 6]);
});

test('SIRE: formato desconocido y varias empresas se rechazan', () => {
  assert.throws(() => leerArchivoSire('a,b,c\n1,2,3'), ErrorArchivoSire);
  assert.throws(() => leerArchivoSire([CAB_VENTAS, venta('A1'), venta('A2').replace('20999000011', '20999000020')].join('\n')), ErrorArchivoSire);
});

test('céntimos sin errores de redondeo', () => {
  assert.equal(aCentimos('6.1'), 610);
  assert.equal(aCentimos('1,378.98'), 137898);
  assert.equal(aCentimos('-4.80'), -480);
  assert.equal(aCentimos(''), 0);
});
