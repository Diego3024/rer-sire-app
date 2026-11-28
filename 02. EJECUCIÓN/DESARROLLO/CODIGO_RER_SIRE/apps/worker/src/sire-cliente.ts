// Adaptador de la API de SIRE (A05 §6.3, A12): token OAuth 2.0 con las credenciales de la empresa,
// pedido de la propuesta (ticket), espera del archivo y descarga del .zip.
// Rutas según los manuales API RVIE v31 y RCE v28 de SUNAT.

export type Registro = 'COMPRA' | 'VENTA';

export interface CredencialSire {
  client_id: string;
  client_secret: string;
  usuario_sol: string;
  clave_sol: string;
}

export interface ConfigSire {
  apiUrl: string;
  tokenUrl: string;
  /** Esperas entre consultas del ticket (ms). */
  esperas?: number[];
  tiempoMaximoMs?: number;
  permitirLocal?: boolean;
}

export type TipoErrorSire = 'CREDENCIALES' | 'NO_DISPONIBLE' | 'SIN_DATOS' | 'RESPUESTA';

export class ErrorSire extends Error {
  constructor(mensaje: string, readonly tipo: TipoErrorSire, readonly estado?: number, readonly detalle?: string) {
    super(mensaje);
  }
}

export interface TramoPrueba {
  ok: boolean;
  detalle: string;
}

export interface ResultadoPrueba {
  ok: boolean;
  autenticacion: TramoPrueba;
  autorizacion: TramoPrueba;
}

class TicketAunNoVisible extends Error {}

export const MENSAJE_SIRE_CAIDO = 'SUNAT no responde. Importa el archivo .txt del registro elegido.';

const RUTA_PROPUESTA = {
  COMPRA: '/v1/contribuyente/migeigv/libros/rce/propuesta/web/propuesta/{periodo}/exportacioncomprobantepropuesta',
  VENTA: '/v1/contribuyente/migeigv/libros/rvie/propuesta/web/propuesta/{periodo}/exportapropuesta',
};
const RUTA_TICKETS = '/v1/contribuyente/migeigv/libros/rvierce/gestionprocesosmasivos/web/masivo/consultaestadotickets';
const RUTA_ARCHIVO = '/v1/contribuyente/migeigv/libros/rvierce/gestionprocesosmasivos/web/masivo/archivoreporte';
const RUTA_PERIODOS = '/v1/contribuyente/migeigv/libros/rvierce/padron/web/omisos/{codLibro}/periodos';
const CODIGO_LIBRO = { COMPRA: '080000', VENTA: '140000' };

type Objeto = Record<string, unknown>;

/** Busca en la respuesta (cuya forma varía entre versiones) el primer texto con alguna de las claves. */
function buscarTexto(valor: unknown, claves: string[]): string | null {
  if (Array.isArray(valor)) {
    for (const v of valor) {
      const r = buscarTexto(v, claves);
      if (r) return r;
    }
    return null;
  }
  if (!valor || typeof valor !== 'object') return null;
  const o = valor as Objeto;
  for (const c of claves) {
    if (typeof o[c] === 'string' && o[c]) return o[c] as string;
    if (typeof o[c] === 'number') return String(o[c]);
  }
  for (const hijo of Object.values(o)) {
    const r = buscarTexto(hijo, claves);
    if (r) return r;
  }
  return null;
}

function contarClave(valor: unknown, clave: string): number {
  if (Array.isArray(valor)) return valor.reduce((n: number, v) => n + contarClave(v, clave), 0);
  if (!valor || typeof valor !== 'object') return 0;
  return Object.entries(valor as Objeto).reduce((n, [c, v]) => n + (c === clave ? 1 : 0) + contarClave(v, clave), 0);
}

/** Mensaje que SUNAT pone en el cuerpo del error, sin HTML y recortado. */
function mensajeSunat(texto: string): string | undefined {
  try {
    const datos = JSON.parse(texto) as unknown;
    const m = buscarTexto(datos, ['error_description', 'msg', 'desMensaje', 'message', 'mensaje', 'error']);
    if (m) return m.slice(0, 300);
  } catch {
    if (/<html|<!doctype/i.test(texto)) return 'respuesta HTML (filtro de seguridad de SUNAT)';
  }
  const limpio = texto.replace(/\s+/g, ' ').trim();
  return limpio ? limpio.slice(0, 300) : undefined;
}

function contieneCodigo(valor: unknown, codigo: string): boolean {
  if (Array.isArray(valor)) return valor.some((v) => contieneCodigo(v, codigo));
  if (!valor || typeof valor !== 'object') return false;
  return Object.entries(valor as Objeto).some(([clave, v]) =>
    (['cod', 'codigo', 'code'].includes(clave) && String(v) === codigo) || contieneCodigo(v, codigo));
}

export class SireCliente {
  constructor(private readonly config: ConfigSire) {
    for (const url of [config.apiUrl, config.tokenUrl]) this.verificarHost(url);
  }

  /** Solo se habla con SUNAT (previene SSRF, A05 §6.3). */
  private verificarHost(url: string) {
    const { hostname, protocol } = new URL(url);
    const local = hostname === '127.0.0.1' || hostname === 'localhost';
    const valido = (protocol === 'https:' && hostname.endsWith('.sunat.gob.pe')) || (this.config.permitirLocal && local);
    if (!valido) throw new ErrorSire(`Dirección no permitida para SIRE: ${hostname}`, 'RESPUESTA');
  }

  async descargarPropuesta(
    ruc: string, registro: Registro, periodo: string, credencial: CredencialSire, avance: (paso: string) => Promise<void> = async () => {},
  ): Promise<{ contenido: Buffer; nombre: string; ticket: string }> {
    await avance('1 de 4 · Ingresando a SUNAT con las credenciales de la empresa');
    const token = await this.token(ruc, credencial);

    await avance('2 de 4 · Pidiendo la propuesta a SIRE');
    const ruta = RUTA_PROPUESTA[registro].replace('{periodo}', periodo);
    const parametros = new URLSearchParams({ codTipoArchivo: '0' });
    if (registro === 'COMPRA') parametros.set('codOrigenEnvio', '2');
    let solicitud: unknown;
    try {
      solicitud = await this.json(await this.pedir(`${this.config.apiUrl}${ruta}?${parametros}`, token));
    } catch (e) {
      if (e instanceof ErrorSire && e.tipo === 'SIN_DATOS') {
        const msg = registro === 'VENTA' ? 'SUNAT no registra ventas para este mes.' : 'SUNAT no registra compras para este mes.';
        throw new ErrorSire(msg, 'SIN_DATOS', e.estado, e.detalle);
      }
      throw e;
    }
    const ticket = buscarTexto(solicitud, ['numTicket', 'num_ticket']);
    if (!ticket) throw new ErrorSire('SUNAT no devolvió el número de ticket de la descarga.', 'RESPUESTA');

    await avance(`3 de 4 · SUNAT está preparando el archivo (ticket ${ticket})`);
    const { nombre, codigo, codProceso } = await this.esperarArchivo(token, periodo, ticket);

    await avance('4 de 4 · Descargando el archivo');
    const descarga = new URLSearchParams({
      nomArchivoReporte: nombre,
      codTipoArchivoReporte: codigo ?? 'null',
      codLibro: CODIGO_LIBRO[registro],
      perTributario: periodo,
      codProceso,
      numTicket: ticket,
    });
    const respuesta = await this.pedir(`${this.config.apiUrl}${RUTA_ARCHIVO}?${descarga}`, token);
    return { contenido: Buffer.from(await respuesta.arrayBuffer()), nombre, ticket };
  }

  /**
   * «Probar conexión» (como en SISCONT): pide el token y consulta los periodos habilitados de RCE y RVIE.
   * No pide propuestas ni genera tickets, así que no cambia nada en SUNAT.
   */
  async probar(ruc: string, credencial: CredencialSire): Promise<ResultadoPrueba> {
    const SIN_RESPUESTA = 'SUNAT no respondió: su servicio está caído o este servidor no logra conectarse con SUNAT.';
    const mensaje = (error: ErrorSire) => (error.tipo === 'NO_DISPONIBLE' ? SIN_RESPUESTA : error.message);
    const ocultar = (texto: string) =>
      [credencial.client_secret, credencial.clave_sol].filter((v) => v.length >= 4).reduce((t, v) => t.split(v).join('•••'), texto);
    let token: string;
    try {
      token = await this.token(ruc, credencial);
    } catch (e) {
      const error = e instanceof ErrorSire ? e : new ErrorSire(MENSAJE_SIRE_CAIDO, 'NO_DISPONIBLE');
      const detalle = error.detalle ? ` SUNAT dijo: «${ocultar(error.detalle)}».` : '';
      const codigo = error.estado ? ` (HTTP ${error.estado})` : '';
      return {
        ok: false,
        autenticacion: { ok: false, detalle: `${mensaje(error)}${codigo}${detalle}` },
        autorizacion: { ok: false, detalle: 'No se comprobó porque SUNAT no entregó el token.' },
      };
    }
    const autenticacion = { ok: true, detalle: 'SUNAT entregó el token: el client_id, el client_secret, el usuario SOL y la clave SOL son correctos.' };

    const resultados: string[] = [];
    let todoBien = true;
    for (const [registro, nombre] of [['COMPRA', 'Compras (RCE)'], ['VENTA', 'Ventas (RVIE)']] as const) {
      const url = `${this.config.apiUrl}${RUTA_PERIODOS.replace('{codLibro}', CODIGO_LIBRO[registro])}`;
      try {
        const cuerpo = await this.json(await this.pedir(url, token));
        const periodos = contarClave(cuerpo, 'perTributario');
        resultados.push(`${nombre}: SUNAT respondió${periodos ? ` con ${periodos} periodos habilitados` : ''}.`);
      } catch (e) {
        todoBien = false;
        const error = e instanceof ErrorSire ? e : new ErrorSire(MENSAJE_SIRE_CAIDO, 'NO_DISPONIBLE');
        const detalle = error.detalle ? ` SUNAT dijo: «${ocultar(error.detalle)}».` : '';
        resultados.push(`${nombre}: ${mensaje(error)}${detalle}`);
      }
    }
    const pista = todoBien ? '' : ' Si el token salió bien pero esto falla, revisa en Menú SOL que la credencial tenga la URI «MIGE RCE y RVIE – SIRE» y que el usuario SOL tenga RCE y RVIE; los permisos nuevos pueden tardar unas horas.';
    return { ok: todoBien, autenticacion, autorizacion: { ok: todoBien, detalle: resultados.join(' ') + pista } };
  }

  private async token(ruc: string, c: CredencialSire): Promise<string> {
    const url = `${this.config.tokenUrl}/${encodeURIComponent(c.client_id)}/oauth2/token/`;
    const cuerpo = new URLSearchParams({
      grant_type: 'password',
      scope: 'https://api-sire.sunat.gob.pe',
      client_id: c.client_id,
      client_secret: c.client_secret,
      username: `${ruc}${c.usuario_sol}`,
      password: c.clave_sol,
    });
    let respuesta: Response;
    try {
      respuesta = await this.fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' }, body: cuerpo });
    } catch (e) {
      if (e instanceof ErrorSire && e.tipo === 'RESPUESTA') {
        throw new ErrorSire('SUNAT rechazó las credenciales de la empresa. Pide al contador que las revise y las vuelva a registrar.', 'CREDENCIALES', e.estado, e.detalle);
      }
      throw e;
    }
    const token = buscarTexto(await this.json(respuesta), ['access_token']);
    if (!token) throw new ErrorSire('SUNAT respondió sin token de acceso.', 'RESPUESTA');
    return token;
  }

  private async esperarArchivo(token: string, periodo: string, ticket: string) {
    const esperas = this.config.esperas ?? [2000, 3000, 5000, 8000, 10000];
    const limite = Date.now() + (this.config.tiempoMaximoMs ?? 180_000);
    for (let intento = 0; ; intento++) {
      const parametros = new URLSearchParams({ perIni: periodo, perFin: periodo, page: '1', perPage: '20', numTicket: ticket });
      let cuerpo: unknown;
      try {
        cuerpo = await this.json(await this.pedir(`${this.config.apiUrl}${RUTA_TICKETS}?${parametros}`, token, true));
      } catch (error) {
        if (!(error instanceof TicketAunNoVisible)) throw error;
        cuerpo = null;
      }
      const nombre = buscarTexto(cuerpo, ['nomArchivoReporte', 'nombreArchivoReporte']);
      if (nombre) {
        const codProceso = buscarTexto(cuerpo, ['codProceso']);
        if (!codProceso) throw new ErrorSire('SUNAT informó el archivo, pero sin el código de proceso para descargarlo.', 'RESPUESTA');
        return { nombre, codigo: buscarTexto(cuerpo, ['codTipoArchivoReporte', 'codTipoAchivoReporte']), codProceso };
      }
      const estado = buscarTexto(cuerpo, ['desEstadoProceso', 'desEstadoEnvio', 'estado']) ?? '';
      if (/error|rechaz|fall|cancel/i.test(estado)) throw new ErrorSire(`SUNAT no pudo preparar el archivo: ${estado}.`, 'RESPUESTA');
      if (Date.now() > limite) {
        throw new ErrorSire(`SUNAT sigue preparando el archivo (ticket ${ticket}). Vuelve a intentarlo en unos minutos o importa el archivo .txt.`, 'NO_DISPONIBLE');
      }
      await new Promise((r) => setTimeout(r, esperas[Math.min(intento, esperas.length - 1)]));
    }
  }

  private pedir(url: string, token: string, consultaTicket = false): Promise<Response> {
    return this.fetch(url, { headers: { Accept: 'application/json', Authorization: `Bearer ${token}` } }, consultaTicket);
  }

  /** 30 s por petición; reintenta dos veces ante 429 o 5xx. Los mensajes nunca incluyen credenciales ni tokens. */
  private async fetch(url: string, opciones: RequestInit, consultaTicket = false): Promise<Response> {
    this.verificarHost(url);
    for (let intento = 0; intento < 3; intento++) {
      const control = new AbortController();
      const reloj = setTimeout(() => control.abort(), 30_000);
      let respuesta: Response;
      try {
        respuesta = await fetch(url, { ...opciones, signal: control.signal });
      } catch {
        if (intento < 2) continue;
        throw new ErrorSire(MENSAJE_SIRE_CAIDO, 'NO_DISPONIBLE');
      } finally {
        clearTimeout(reloj);
      }
      if (respuesta.ok) return respuesta;
      if ((respuesta.status === 429 || respuesta.status >= 500) && intento < 2) {
        await new Promise((r) => setTimeout(r, 500 * (intento + 1)));
        continue;
      }
      if (respuesta.status >= 500 || respuesta.status === 429) throw new ErrorSire(MENSAJE_SIRE_CAIDO, 'NO_DISPONIBLE');
      const texto = await respuesta.text().catch(() => '');
      if (consultaTicket && respuesta.status === 422) {
        try {
          const datos = JSON.parse(texto) as unknown;
          if (contieneCodigo(datos, '1070')) throw new TicketAunNoVisible();
        } catch (error) {
          if (error instanceof TicketAunNoVisible) throw error;
        }
      }
      if (respuesta.status === 422 && /sin (informaci|comprobantes|registros)|no existe/i.test(texto)) {
        throw new ErrorSire('SUNAT no tiene comprobantes de ese registro para el periodo.', 'SIN_DATOS', respuesta.status, mensajeSunat(texto));
      }
      throw new ErrorSire(`SUNAT respondió con el código ${respuesta.status}.`, 'RESPUESTA', respuesta.status, mensajeSunat(texto));
    }
    throw new ErrorSire(MENSAJE_SIRE_CAIDO, 'NO_DISPONIBLE');
  }

  private async json(respuesta: Response): Promise<unknown> {
    try {
      return await respuesta.json();
    } catch {
      throw new ErrorSire('SUNAT respondió en un formato no reconocido.', 'RESPUESTA');
    }
  }
}

/** Cortocircuito (A05 §9): tras 3 caídas seguidas en 10 minutos, no se insiste durante 5 minutos. */
export class Cortocircuito {
  private fallas: number[] = [];
  private abiertoHasta = 0;

  permitido(ahora = Date.now()): boolean {
    return ahora >= this.abiertoHasta;
  }

  exito() {
    this.fallas = [];
  }

  falla(ahora = Date.now()) {
    this.fallas = [...this.fallas.filter((t) => ahora - t < 10 * 60_000), ahora];
    if (this.fallas.length >= 3) {
      this.abiertoHasta = ahora + 5 * 60_000;
      this.fallas = [];
    }
  }
}
