import 'reflect-metadata';
import { Logger } from '@nestjs/common';
import { crearAplicacion } from './aplicacion';
import { leerConfig } from './config';

async function iniciar() {
  const app = await crearAplicacion();
  const { puerto, host } = leerConfig();
  await app.listen(puerto, host);
  new Logger('API').log(`RER Control API en http://${host}:${puerto}/api`);
}

iniciar();
