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
