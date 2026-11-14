// Las pruebas usan la base rer_sire_test, nunca la de trabajo.
const path = require('node:path');
const fs = require('node:fs');
const archivo = path.resolve(__dirname, '..', '..', '..', '.env');
if (fs.existsSync(archivo)) process.loadEnvFile(archivo);
process.env.NODE_ENV = 'test';
process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
process.env.COOKIE_SEGURA = 'false';
process.env.LIMITE_INGRESOS_POR_MINUTO = '10000';
