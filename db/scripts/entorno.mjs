import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

export const raiz = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

const archivoEnv = path.join(raiz, '.env');
if (existsSync(archivoEnv)) process.loadEnvFile(archivoEnv);

export const esPrueba = process.argv.includes('--test');

export function urlMigracion() {
  const url = esPrueba ? process.env.TEST_MIGRACION_URL : process.env.MIGRACION_URL;
  if (!url) throw new Error(`Falta ${esPrueba ? 'TEST_MIGRACION_URL' : 'MIGRACION_URL'} en .env`);
  return url;
}

export function esScriptPrincipal(urlModulo) {
  return fileURLToPath(urlModulo) === path.resolve(process.argv[1] ?? '');
}
