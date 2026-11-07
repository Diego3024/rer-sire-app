// Cliente de la API. El token de acceso vive solo en memoria (A09 §3); la cookie de refresco es httpOnly.

export class ErrorApi extends Error {
  constructor(
    readonly estado: number,
    mensaje: string,
    readonly errores: Array<{ campo: string | null; mensaje: string }> = [],
  ) {
    super(mensaje);
  }

  errorDe(campo: string): string | undefined {
    return this.errores.find((e) => e.campo === campo)?.mensaje;
  }
}

let tokenAcceso: string | null = null;
let refrescoEnCurso: Promise<unknown> | null = null;
let alTerminarSesion: () => void = () => {};

export function fijarToken(token: string | null) {
  tokenAcceso = token;
}

export function alTerminar(fn: () => void) {
  alTerminarSesion = fn;
}

async function pedir(metodo: string, ruta: string, cuerpo?: unknown): Promise<Response> {
  const cabeceras: Record<string, string> = {};
  const esFormulario = cuerpo instanceof FormData;
  if (cuerpo !== undefined && !esFormulario) cabeceras['Content-Type'] = 'application/json';
  if (tokenAcceso) cabeceras.Authorization = `Bearer ${tokenAcceso}`;
  return fetch(`/api${ruta}`, {
    method: metodo,
    headers: cabeceras,
    body: cuerpo === undefined ? undefined : esFormulario ? cuerpo : JSON.stringify(cuerpo),
    credentials: 'same-origin',
  });
}

async function leer<T>(r: Response): Promise<T> {
  if (r.status === 204) return undefined as T;
  const datos = await r.json().catch(() => ({}));
  if (!r.ok) throw new ErrorApi(r.status, datos.mensaje ?? 'No se pudo completar la acción.', datos.errores);
  return datos as T;
}

/** Pide un token nuevo con la cookie de refresco. Una sola petición a la vez, para no gastar el token dos veces. */
export function refrescar<T>(): Promise<T> {
  refrescoEnCurso ??= pedir('POST', '/sesiones/refrescar')
    .then((r) => leer<T & { tokenAcceso: string }>(r))
    .then((d) => {
      tokenAcceso = d.tokenAcceso;
      return d;
    })
    .finally(() => {
      refrescoEnCurso = null;
    });
  return refrescoEnCurso as Promise<T>;
}

export async function api<T = unknown>(metodo: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE', ruta: string, cuerpo?: unknown): Promise<T> {
  let r = await pedir(metodo, ruta, cuerpo);
  if (r.status === 401 && tokenAcceso) {
    try {
      await refrescar();
      r = await pedir(metodo, ruta, cuerpo);
    } catch {
      tokenAcceso = null;
      alTerminarSesion();
    }
  }
  return leer<T>(r);
}
