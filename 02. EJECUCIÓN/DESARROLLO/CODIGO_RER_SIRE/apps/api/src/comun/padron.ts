import { BadRequestException, ServiceUnavailableException } from '@nestjs/common';
import { LIMITES } from '@rer/compartido';

/**
 * Consulta de RUC (padrón de SUNAT) y DNI (RENIEC) con un servicio externo, para no escribir a mano la razón social
 * o el nombre. Funciona con decolecta (el mismo de SISCONT, variable DECOLECTA_TOKEN) o con APIs Perú
 * (APISPERU_TOKEN). Sin token, la persona escribe los datos. Nunca se devuelve el token ni el mensaje del proveedor.
 */
type Tipo = 'ruc' | 'dni';

interface Proveedor {
  nombre: string;
  url: (tipo: Tipo, numero: string) => URL;
  cabeceras: Record<string, string>;
}

function proveedor(): Proveedor | null {
  const decolecta = process.env.DECOLECTA_TOKEN?.trim();
  if (decolecta) {
    return {
      nombre: 'decolecta',
      url: (tipo, numero) => {
        const u = new URL(tipo === 'ruc' ? 'https://api.decolecta.com/v1/sunat/ruc' : 'https://api.decolecta.com/v1/reniec/dni');
        u.searchParams.set('numero', numero);
        return u;
      },
      cabeceras: { Authorization: `Bearer ${decolecta}` },
    };
  }
  const apisperu = process.env.APISPERU_TOKEN?.trim();
  if (apisperu) {
    return {
      nombre: 'APIs Perú',
      url: (tipo, numero) => {
        const u = new URL(`https://dniruc.apisperu.com/api/v1/${tipo}/${numero}`);
        u.searchParams.set('token', apisperu);
        return u;
      },
      cabeceras: {},
    };
  }
  return null;
}

async function consultar(tipo: Tipo, numero: string): Promise<Record<string, unknown>> {
  const documento = tipo.toUpperCase();
  const p = proveedor();
  if (!p) throw new ServiceUnavailableException({ mensaje: `La consulta de ${documento} no está configurada. Escribe los datos a mano.` });
  let respuesta: Response;
  try {
    respuesta = await fetch(p.url(tipo, numero), { headers: { Accept: 'application/json', ...p.cabeceras }, signal: AbortSignal.timeout(10000), redirect: 'error' });
  } catch {
    throw new ServiceUnavailableException({ mensaje: `No se pudo consultar el ${documento} ahora. Escribe los datos a mano o inténtalo más tarde.` });
  }
  if (respuesta.status === 404 || respuesta.status === 422) throw new BadRequestException({ mensaje: `No se encontró el ${documento} ${numero}. Revisa el número.` });
  if (respuesta.status === 401 || respuesta.status === 403) throw new ServiceUnavailableException({ mensaje: `El servicio de consulta (${p.nombre}) rechazó el token. Revisa la configuración.` });
  if (respuesta.status === 429) throw new ServiceUnavailableException({ mensaje: 'Se alcanzó el límite de consultas del plan gratuito. Escribe los datos a mano o inténtalo más tarde.' });
  if (!respuesta.ok) throw new ServiceUnavailableException({ mensaje: `El servicio de consulta no respondió bien. Escribe los datos a mano.` });
  const contenido: unknown = await respuesta.json().catch(() => null);
  const registro = (Array.isArray(contenido) ? contenido[0] : contenido) as Record<string, unknown> | null;
  if (!registro || typeof registro !== 'object' || registro.success === false) {
    throw new BadRequestException({ mensaje: `No se encontró información para el ${documento} ${numero}. Revisa el número.` });
  }
  return registro;
}

const texto = (r: Record<string, unknown>, claves: string[]) => {
  for (const clave of claves) {
    const v = r[clave];
    if (typeof v === 'string' && v.trim()) return v.replace(/\s+/g, ' ').trim();
  }
  return undefined;
};

export async function consultarRuc(ruc: string) {
  const r = await consultar('ruc', ruc);
  const numero = texto(r, ['numero_documento', 'ruc', 'numeroDocumento']);
  const razonSocial = texto(r, ['razon_social', 'razonSocial', 'nombre_o_razon_social', 'nombre']);
  if (!razonSocial || (numero && numero !== ruc)) throw new BadRequestException({ mensaje: `No se encontró la razón social del RUC ${ruc}. Escríbela a mano.` });
  const ubicacion = [texto(r, ['departamento']), texto(r, ['provincia']), texto(r, ['distrito'])].filter(Boolean).join(' - ');
  const direccion = texto(r, ['direccion', 'direccion_completa']);
  const domicilio = [direccion && direccion !== '-' ? direccion : undefined, ubicacion].filter(Boolean).join(', ');
  return {
    ruc,
    razonSocial: razonSocial.slice(0, LIMITES.razonSocial),
    domicilioFiscal: domicilio.slice(0, LIMITES.domicilioFiscal),
    estado: texto(r, ['estado']) ?? null,
    condicion: texto(r, ['condicion']) ?? null,
  };
}

export async function consultarDni(dni: string) {
  const r = await consultar('dni', dni);
  const numero = texto(r, ['document_number', 'dni', 'numeroDocumento']);
  const completo = texto(r, ['full_name', 'nombre_completo']);
  const partes = [texto(r, ['first_name', 'nombres']), texto(r, ['first_last_name', 'apellidoPaterno', 'apellido_paterno']), texto(r, ['second_last_name', 'apellidoMaterno', 'apellido_materno'])];
  const nombre = partes[0] ? partes.filter(Boolean).join(' ') : completo;
  if (!nombre || (numero && numero !== dni)) throw new BadRequestException({ mensaje: `No se encontró el DNI ${dni}. Escribe el nombre a mano.` });
  return { dni, nombre: nombre.slice(0, LIMITES.nombreUsuario) };
}
