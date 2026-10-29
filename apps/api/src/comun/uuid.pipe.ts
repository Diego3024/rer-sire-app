import { NotFoundException, ParseUUIDPipe } from '@nestjs/common';

export const IdValido = new ParseUUIDPipe({ exceptionFactory: () => new NotFoundException({ mensaje: 'No encontrado.' }) });
