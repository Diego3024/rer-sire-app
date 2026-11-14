import 'reflect-metadata';
import { Logger } from '@nestjs/common';
import { crearAplicacion } from './aplicacion';
import { leerConfig } from './config';

async function iniciar() {
  const app = await crearAplicacion();
  const { puerto } = leerConfig();
  await app.listen(puerto, '127.0.0.1');
  new Logger('API').log(`RER Control API en http://127.0.0.1:${puerto}/api`);
}

iniciar();
