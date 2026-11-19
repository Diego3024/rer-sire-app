import { Controller, Get } from '@nestjs/common';
import { Publico } from './peticion';

/** Comprobación de salud para la plataforma de despliegue. No toca la base: si ella cae, la API sigue respondiendo. */
@Controller('salud')
export class SaludController {
  @Get()
  @Publico()
  salud() {
    return { estado: 'ok' };
  }
}
