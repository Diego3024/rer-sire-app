import { rucValido } from './ruc';

// Lector común de los archivos de SIRE (A11, ADR-04): el archivo subido y la descarga por API
// entregan el mismo texto y pasan por aquí. Compras (RCE) y ventas (RVIE) en .csv (coma) o .txt (|).

export type Registro = 'COMPRA' | 'VENTA';

export const NOMBRE_REGISTRO: Record<Registro, string> = {
  COMPRA: 'Compras (RCE)',
  VENTA: 'Ventas (RVIE)',
};

export interface ComprobanteSire {
  fila: number;
  car: string;
  tipoComprobante: string;
  serie: string;
  numero: string;
  fechaEmision: string;
  fechaVencimiento: string | null;
  tipoDocContraparte: string;
  nroDocContraparte: string;
  razonSocialContraparte: string | null;
  moneda: string;
  tipoCambio: number;
  /** Importes en soles (céntimos), convertidos con el tipo de cambio de SIRE cuando la moneda no es PEN. */
  baseGravada: number;
  igv: number;
  noGravado: number;
  otrosTributos: number;
  total: number;
  /** Total en la moneda original (céntimos) cuando no es PEN. */
  importeOriginal: number | null;
  /** Desglose (céntimos, en soles). Ventas: exportación, exonerado e inafecto. Compras: base e IGV por destino. */
  valorExportacion: number;
  exonerado: number;
  inafecto: number;
  baseDg: number;
  igvDg: number;
  baseDgng: number;
  igvDgng: number;
  baseDng: number;
  igvDng: number;
  isc: number;
  icbper: number;
  /** 18 o 10 (IGV reducido para restaurantes y hoteles MYPE, Ley 31556). */
  tasaIgv: number;
  /** RUC del proveedor o cliente con dígito verificador válido; null si no se identifica con RUC. */
  rucContraparteValido: boolean | null;
  esImportacion: boolean;
  docModificado: { fecha: string | null; tipo: string; serie: string; numero: string } | null;
  estadoSunat: string | null;
  /** La fila tal como vino de SUNAT; ningún campo se borra (A05 §5.3). */
  origen: Record<string, string>;
}

export interface ErrorFila {
  fila: number;
  mensaje: string;
}

export interface LecturaSire {
  registro: Registro;
  formato: 'CSV' | 'TXT';
  versionLayout: string;
  ruc: string | null;
  periodo: string | null;
  filasLeidas: number;
  comprobantes: ComprobanteSire[];
  errores: ErrorFila[];
}

export class ErrorArchivoSire extends Error {}

/** Notas de crédito: restan en los totales del mes. */
const TIPOS_NOTA_CREDITO = new Set(['07', '87', '97']);

const COLUMNAS_VENTA = ['Valor Facturado Exportación', 'BI Gravada', 'IGV / IPM'];
const COLUMNAS_COMPRA = ['BI Gravado DG', 'IGV / IPM DG', 'Valor Adq. NG'];

function partirLinea(linea: string, separador: string): string[] {
  if (!linea.includes('"')) return linea.split(separador);
  const campos: string[] = [];
  let actual = '';
  let entreComillas = false;
  for (let i = 0; i < linea.length; i++) {
    const c = linea[i];
    if (c === '"') {
      if (entreComillas && linea[i + 1] === '"') {
        actual += '"';
        i++;
      } else entreComillas = !entreComillas;
    } else if (c === separador && !entreComillas) {
      campos.push(actual);
      actual = '';
    } else actual += c;
  }
  campos.push(actual);
  return campos;
}

/** Importe en céntimos; acepta «1,234.56», «-12.5» y vacío (0). */
export function aCentimos(valor: string | undefined): number {
  const texto = (valor ?? '').trim().replace(/,/g, '');
  if (texto === '') return 0;
  if (!/^-?\d+(\.\d+)?$/.test(texto)) throw new Error(`importe no válido «${valor}»`);
  const negativo = texto.startsWith('-');
  const [entero, decimales = ''] = texto.replace('-', '').split('.');
  const dec = (decimales + '000').slice(0, 3);
  let centimos = Number(entero) * 100 + Number(dec.slice(0, 2));
  if (Number(dec[2]) >= 5) centimos += 1;
  return negativo ? -centimos : centimos;
}

/** dd/mm/aaaa → aaaa-mm-dd */
function aFecha(valor: string | undefined, obligatoria: boolean): string | null {
  const texto = (valor ?? '').trim();
  if (texto === '') {
    if (obligatoria) throw new Error('falta la fecha de emisión');
    return null;
  }
  const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(texto);
  if (!m) throw new Error(`fecha no válida «${texto}»`);
  const [, d, mes, a] = m;
  const fecha = new Date(Date.UTC(Number(a), Number(mes) - 1, Number(d)));
  if (fecha.getUTCDate() !== Number(d) || fecha.getUTCMonth() !== Number(mes) - 1) throw new Error(`fecha no válida «${texto}»`);
  return `${a}-${mes}-${d}`;
}

function convertir(centimos: number, tipoCambio: number, moneda: string): number {
  return moneda === 'PEN' ? centimos : Math.round(centimos * tipoCambio);
}

/** Quita la marca BOM y decide el separador por la línea de cabecera. */
export function leerArchivoSire(texto: string): LecturaSire {
  const lineas = texto.replace(/^﻿/, '').split(/\r?\n/);
  while (lineas.length && lineas[lineas.length - 1].trim() === '') lineas.pop();
  if (lineas.length === 0) throw new ErrorArchivoSire('El archivo está vacío.');
  const cabeceraTexto = lineas[0];
  const separador = (cabeceraTexto.match(/\|/g)?.length ?? 0) > (cabeceraTexto.match(/,/g)?.length ?? 0) ? '|' : ',';
  const cabecera = partirLinea(cabeceraTexto, separador).map((c) => c.trim());
  const indice = new Map(cabecera.map((c, i) => [c, i]));

  const esVenta = COLUMNAS_VENTA.every((c) => indice.has(c));
  const esCompra = COLUMNAS_COMPRA.every((c) => indice.has(c));
  if (!esVenta && !esCompra) {
    throw new ErrorArchivoSire('No se reconoce el formato: el archivo no es una propuesta de compras (RCE) ni de ventas (RVIE) de SIRE.');
  }
  for (const c of ['CAR SUNAT', 'Periodo', 'Fecha de emisión', 'Tipo CP/Doc.', 'Total CP']) {
    if (!indice.has(c)) throw new ErrorArchivoSire(`Al archivo le falta la columna «${c}».`);
  }
  const registro: Registro = esVenta ? 'VENTA' : 'COMPRA';
  const columnaRuc = registro === 'VENTA' ? 'Ruc' : 'RUC';
  const columnaContraparte = registro === 'VENTA' ? 'Apellidos Nombres/ Razón Social' : 'Apellidos Nombres/ Razón  Social';

  const comprobantes: ComprobanteSire[] = [];
  const errores: ErrorFila[] = [];
  const carsVistos = new Set<string>();
  const rucs = new Set<string>();
  const periodos = new Set<string>();
  let filasLeidas = 0;

  for (let n = 1; n < lineas.length; n++) {
    if (lineas[n].trim() === '') continue;
    filasLeidas++;
    const fila = n + 1;
    const campos = partirLinea(lineas[n], separador);
    const origen: Record<string, string> = {};
    cabecera.forEach((c, i) => {
      origen[c] = (campos[i] ?? '').trim();
    });
    const v = (c: string) => origen[c] ?? '';
    try {
      if (campos.length < cabecera.length - 1) throw new Error('la fila tiene menos columnas que la cabecera');
      const car = v('CAR SUNAT');
      if (!car) throw new Error('falta el CAR');
      if (carsVistos.has(car)) throw new Error(`el CAR ${car} está repetido en el archivo`);
      const tipo = v('Tipo CP/Doc.');
      if (!/^\d{2}$/.test(tipo)) throw new Error('falta el tipo de comprobante');
      const nroDoc = v('Nro Doc Identidad');
      const tipoDoc = v('Tipo Doc Identidad');
      if (tipo !== '53' && tipoDoc === '6' && !/^\d{11}$/.test(nroDoc)) throw new Error('el RUC del proveedor o cliente no es válido');
      if (registro === 'COMPRA' && tipo !== '53' && !nroDoc) throw new Error('falta el RUC del proveedor');

      const moneda = v('Moneda') || 'PEN';
      const tipoCambio = Number(v(registro === 'VENTA' ? 'Tipo Cambio' : 'Tipo de Cambio') || '1');
      if (!(tipoCambio > 0)) throw new Error('tipo de cambio no válido');
      if (moneda !== 'PEN' && tipoCambio === 1) throw new Error(`comprobante en ${moneda} sin tipo de cambio`);
      const c = (col: string) => convertir(aCentimos(v(col)), tipoCambio, moneda);

      const cero = () => 0;
      const venta = registro === 'VENTA';
      const valorExportacion = venta ? c('Valor Facturado Exportación') : 0;
      const exonerado = venta ? c('Mto Exonerado') : 0;
      const inafecto = venta ? c('Mto Inafecto') : 0;
      const baseDg = venta ? cero() : c('BI Gravado DG');
      const igvDg = venta ? cero() : c('IGV / IPM DG');
      const baseDgng = venta ? cero() : c('BI Gravado DGNG');
      const igvDgng = venta ? cero() : c('IGV / IPM DGNG');
      const baseDng = venta ? cero() : c('BI Gravado DNG');
      const igvDng = venta ? cero() : c('IGV / IPM DNG');
      // Los descuentos globales de ventas reducen la base y el IGV, vengan con el signo que vengan.
      const base = venta ? c('BI Gravada') - Math.abs(c('Dscto BI')) : baseDg + baseDgng + baseDng;
      const igv = venta ? c('IGV / IPM') - Math.abs(c('Dscto IGV / IPM')) : igvDg + igvDgng + igvDng;
      const noGravado = venta ? valorExportacion + exonerado + inafecto : c('Valor Adq. NG');
      const isc = c('ISC');
      const icbper = c('ICBPER');
      const otros = isc + icbper + c(venta ? 'Otros Tributos' : 'Otros Trib/ Cargos');
      const totalOriginal = aCentimos(v('Total CP'));
      const total = convertir(totalOriginal, tipoCambio, moneda);
      // Las notas de crédito restan: si SUNAT las informa en positivo, se cambia el signo de todos sus importes.
      const signo = TIPOS_NOTA_CREDITO.has(tipo) && total > 0 ? -1 : 1;
      const s = (n: number) => (n === 0 ? 0 : n * signo);
      const razon = base !== 0 ? Math.abs(igv / base) : 0;
      const tasaIgv = base !== 0 && razon > 0.095 && razon < 0.105 ? 10 : 18;

      const tipoMod = v('Tipo CP Modificado');
      comprobantes.push({
        fila,
        car,
        tipoComprobante: tipo,
        serie: v('Serie del CDP').toUpperCase(),
        numero: v('Nro CP o Doc. Nro Inicial (Rango)'),
        fechaEmision: aFecha(v('Fecha de emisión'), true)!,
        fechaVencimiento: aFecha(v('Fecha Vcto/Pago'), false),
        tipoDocContraparte: tipoDoc,
        nroDocContraparte: nroDoc,
        razonSocialContraparte: v(columnaContraparte) || null,
        moneda,
        tipoCambio,
        baseGravada: s(base),
        igv: s(igv),
        noGravado: s(noGravado),
        otrosTributos: s(otros),
        total: s(total),
        importeOriginal: moneda === 'PEN' ? null : s(totalOriginal),
        valorExportacion: s(valorExportacion),
        exonerado: s(exonerado),
        inafecto: s(inafecto),
        baseDg: s(baseDg),
        igvDg: s(igvDg),
        baseDgng: s(baseDgng),
        igvDgng: s(igvDgng),
        baseDng: s(baseDng),
        igvDng: s(igvDng),
        isc: s(isc),
        icbper: s(icbper),
        tasaIgv,
        rucContraparteValido: tipoDoc === '6' ? rucValido(nroDoc) : null,
        esImportacion: tipo === '50' || tipo === '53',
        docModificado: tipoMod
          ? { fecha: aFecha(v('Fecha Emisión Doc Modificado'), false), tipo: tipoMod, serie: v('Serie CP Modificado'), numero: v('Nro CP Modificado') }
          : null,
        estadoSunat: v('Est. Comp') || v('Est. Comp.') || null,
        origen,
      });
      carsVistos.add(car);
      if (v(columnaRuc)) rucs.add(v(columnaRuc));
      if (v('Periodo')) periodos.add(v('Periodo'));
    } catch (e) {
      errores.push({ fila, mensaje: (e as Error).message });
    }
  }

  if (rucs.size > 1) throw new ErrorArchivoSire('El archivo mezcla comprobantes de varias empresas.');
  if (periodos.size > 1) throw new ErrorArchivoSire('El archivo mezcla comprobantes de varios periodos.');
  return {
    registro,
    formato: separador === '|' ? 'TXT' : 'CSV',
    versionLayout: `SIRE-${registro === 'VENTA' ? 'RVIE' : 'RCE'}-${cabecera.length}C`,
    ruc: [...rucs][0] ?? null,
    periodo: [...periodos][0] ?? null,
    filasLeidas,
    comprobantes,
    errores,
  };
}
