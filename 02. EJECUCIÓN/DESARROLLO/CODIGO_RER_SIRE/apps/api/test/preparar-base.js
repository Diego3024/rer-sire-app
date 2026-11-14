// Antes de las pruebas: base de pruebas vacía con todas las migraciones aplicadas.
module.exports = async () => {
  require('./entorno.js');
  const raiz = require('node:path').resolve(__dirname, '..', '..', '..', 'db', 'scripts');
  const { pathToFileURL } = require('node:url');
  const { reiniciar } = await import(pathToFileURL(`${raiz}/reiniciar.mjs`).href);
  const { migrar } = await import(pathToFileURL(`${raiz}/migrar.mjs`).href);
  const url = process.env.TEST_MIGRACION_URL;
  if (!url || !url.includes('_test')) throw new Error('TEST_MIGRACION_URL debe apuntar a la base de pruebas');
  await reiniciar(url);
  const log = console.log;
  console.log = () => {};
  await migrar(url);
  console.log = log;
};
