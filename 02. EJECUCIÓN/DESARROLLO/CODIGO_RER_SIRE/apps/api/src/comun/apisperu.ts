import { BadGatewayException, BadRequestException, ServiceUnavailableException } from '@nestjs/common';
import { z } from 'zod';

/** Consulta el proveedor sin exponer el token ni devolver mensajes externos al cliente. */
export async function consultarApisPeru(tipo: 'dni' | 'ruc', numero: string): Promise<unknown> {
  const documento = tipo.toUpperCase();
  const token = process.env.APISPERU_TOKEN?.trim();
  if (!token) throw new ServiceUnavailableException({ mensaje: `La consulta de ${documento} no está configurada.` });
  let respuesta: Response;
  try {
    const url = new URL(`https://dniruc.apisperu.com/api/v1/${tipo}/${numero}`);
    url.searchParams.set('token', token);
    respuesta = await fetch(url, {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(10000),
      redirect: 'error',
    });
  } catch {
    throw new BadGatewayException({ mensaje: 'No se pudo conectar con APIs Perú. Inténtalo nuevamente.' });
  }
  if (!respuesta.ok) {
    if (respuesta.status === 401 || respuesta.status === 403) {
      throw new ServiceUnavailableException({ mensaje: 'APIs Perú rechazó la credencial. Revisa el token y el estado del plan.' });
    }
    if (respuesta.status === 404) throw new BadRequestException({ mensaje: `No se encontró el ${documento}.` });
    if (respuesta.status === 429) throw new ServiceUnavailableException({ mensaje: 'APIs Perú ha limitado las consultas. Inténtalo más tarde.' });
    throw new BadGatewayException({ mensaje: 'APIs Perú no pudo completar la consulta. Inténtalo más tarde.' });
  }
  const contenido: unknown = await respuesta.json().catch(() => null);
  const error = z.object({ success: z.literal(false), message: z.string().optional() }).safeParse(contenido);
  if (error.success) {
    if (/no se encontraron resultados/i.test(error.data.message ?? '')) {
      throw new BadRequestException({ mensaje: `APIs Perú no encontró información para el ${documento}. Revisa el número.` });
    }
    throw new ServiceUnavailableException({ mensaje: 'APIs Perú no pudo completar la consulta. Revisa el token y el estado del servicio.' });
  }
  return contenido;
}
