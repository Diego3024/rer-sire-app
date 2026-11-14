import { ArgumentsHost, Catch, ExceptionFilter, HttpException, Logger } from '@nestjs/common';
import type { Response } from 'express';

/** Respuestas con mensaje claro para la persona; nunca datos internos (A05 §8.4). */
@Catch()
export class FiltroErrores implements ExceptionFilter {
  private readonly log = new Logger('API');

  catch(error: unknown, host: ArgumentsHost) {
    const res = host.switchToHttp().getResponse<Response>();
    if (error instanceof HttpException && error.getStatus() === 413) {
      res.status(413).json({ mensaje: 'El archivo pasa los 10 MB permitidos.' });
      return;
    }
    if (error instanceof HttpException) {
      const cuerpo = error.getResponse();
      const datos = typeof cuerpo === 'string' ? { mensaje: cuerpo } : (cuerpo as Record<string, unknown>);
      const mensaje = datos.mensaje ?? (typeof datos.message === 'string' ? datos.message : 'No se pudo completar la acción.');
      const { message: _m, error: _e, statusCode: _s, ...resto } = datos;
      res.status(error.getStatus()).json({ ...resto, mensaje });
      return;
    }
    const pg = error as { code?: string; message?: string };
    if (pg.code === 'P0001') {
      res.status(409).json({ mensaje: pg.message });
      return;
    }
    if (pg.code === '22P02') {
      res.status(400).json({ mensaje: 'Revisa los datos ingresados.' });
      return;
    }
    if (pg.code === 'P0002') {
      res.status(404).json({ mensaje: pg.message });
      return;
    }
    this.log.error(pg.message ?? String(error));
    res.status(500).json({ mensaje: 'Ocurrió un problema. Intenta de nuevo y, si se repite, avisa al administrador.' });
  }
}
