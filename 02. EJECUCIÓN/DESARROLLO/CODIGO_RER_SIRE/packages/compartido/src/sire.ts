import { rucValido } from './ruc';

// Lector común de los archivos de SIRE (A11, ADR-04): el archivo subido y la descarga por API
// entregan el mismo texto y pasan por aquí. Compras (RCE) y ventas (RVIE) en .csv (coma) o .txt (|).
// También acepta el .csv que se abrió y guardó en Excel (punto y coma, ceros perdidos, fechas d/mm/aaaa).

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
  /** CAR de la fila con error, si lo tiene: ese comprobante no se toca al aplicar. */
  car?: string;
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
  /** Filas que no son comprobantes (por ejemplo, totales agregados en Excel): no se cargan ni cuentan como error. */
  avisos: ErrorFila[];
}

export class ErrorArchivoSire extends Error {}

/** Notas de crédito: restan en los totales del mes. */
const TIPOS_NOTA_CREDITO = new Set(['07', '87', '97']);
const TIPOS_ADUANA = new Set(['50', '51', '52', '53', '54']);

const COLUMNAS_VENTA = ['Valor Facturado Exportación', 'BI Gravada', 'IGV / IPM'];
const COLUMNAS_COMPRA = ['BI Gravado DG', 'IGV / IPM DG', 'Valor Adq. NG'];

/** Importes que suman el Total CP de cada registro (verificado con propuestas reales de RCE y RVIE). */
const SUMANDOS_TOTAL: Record<Registro, string[]> = {
  COMPRA: ['BI Gravado DG', 'IGV / IPM DG', 'BI Gravado DGNG', 'IGV / IPM DGNG', 'BI Gravado DNG', 'IGV / IPM DNG', 'Valor Adq. NG', 'ISC', 'ICBPER', 'Otros Trib/ Cargos'],
  VENTA: ['Valor Facturado Exportación', 'BI Gravada', 'Dscto BI', 'IGV / IPM', 'Dscto IGV / IPM', 'Mto Exonerado', 'Mto Inafecto', 'ISC', 'BI Grav IVAP', 'IVAP', 'ICBPER', 'Otros Tributos'],
};
const TOLERANCIA_TOTAL = 100;

const CIENTIFICO = /^\d(?:[.,]\d+)?E\+\d{1,3}$/i;

/** ¿El número que Excel dejó en notación científica (2,0999E+10) corresponde a estos dígitos? */
function coincideCientifico(digitos: string, texto: string): boolean {
  const [mantisa] = texto.toUpperCase().replace(',', '.').split('E');
  const cifras = mantisa.replace('.', '').replace(/^0+/, '').length || 1;
  return Number(digitos).toExponential(cifras - 1) === Number(texto.replace(',', '.')).toExponential(cifras - 1);
}

const MENSAJE_CIENTIFICO = (columna: string, valor: string) =>
  `Excel convirtió «${columna}» en notación científica (${valor}) y se perdieron dígitos. Usa el archivo descargado de SIRE o, antes de guardar en Excel, da formato Texto a esa columna.`;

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

/** Deja el número con punto decimal y sin separador de miles; lanza error si no es un número. */
function normalizarNumero(valor: string | undefined, decimalComa: boolean): string {
  let texto = (valor ?? '').trim().replace(/\s/g, '');
  if (texto === '') return '';
  const coma = texto.lastIndexOf(',');
  const punto = texto.lastIndexOf('.');
  if (coma >= 0 && punto >= 0) texto = coma > punto ? texto.replace(/\./g, '').replace(',', '.') : texto.replace(/,/g, '');
  else if (coma >= 0) texto = decimalComa ? texto.replace(',', '.') : texto.replace(/,/g, '');
  if (!/^-?\d+(\.\d+)?$/.test(texto)) throw new Error(`importe no válido «${valor}»`);
  return texto;
}

/**
 * Importe en céntimos; acepta «1,234.56», «-12.5» y vacío (0). Con decimalComa (archivo guardado por Excel con
 * punto y coma) también «1.234,56» y «12,5».
 */
export function aCentimos(valor: string | undefined, decimalComa = false): number {
  const texto = normalizarNumero(valor, decimalComa);
  if (texto === '') return 0;
  const negativo = texto.startsWith('-');
  const [entero, decimales = ''] = texto.replace('-', '').split('.');
  const dec = (decimales + '000').slice(0, 3);
  let centimos = Number(entero) * 100 + Number(dec.slice(0, 2));
  if (Number(dec[2]) >= 5) centimos += 1;
  return negativo ? -centimos : centimos;
}

/** dd/mm/aaaa (o d/m/aaaa, como la deja Excel) → aaaa-mm-dd */
function aFecha(valor: string | undefined, obligatoria: boolean): string | null {
  const texto = (valor ?? '').trim();
  if (texto === '') {
    if (obligatoria) throw new Error('falta la fecha de emisión');
    return null;
  }
  const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(texto);
  if (!m) throw new Error(`fecha no válida «${texto}»`);
  const [, d1, mes1, a] = m;
  const d = d1.padStart(2, '0');
  const mes = mes1.padStart(2, '0');
  const fecha = new Date(Date.UTC(Number(a), Number(mes) - 1, Number(d)));
  if (fecha.getUTCDate() !== Number(d) || fecha.getUTCMonth() !== Number(mes) - 1) throw new Error(`fecha no válida «${texto}»`);
  return `${a}-${mes}-${d}`;
}

function convertir(centimos: number, tipoCambio: number, moneda: string): number {
  return moneda === 'PEN' ? centimos : Math.round(centimos * tipoCambio);
}

/** Quita la marca BOM y decide el separador por la línea de cabecera: | (TXT), coma (CSV) o punto y coma (Excel). */
export function leerArchivoSire(texto: string): LecturaSire {
  const lineas = texto.replace(/^﻿/, '').split(/\r?\n/);
  while (lineas.length && lineas[lineas.length - 1].trim() === '') lineas.pop();
  if (lineas.length === 0) throw new ErrorArchivoSire('El archivo está vacío.');
  const cabeceraTexto = lineas[0];
  const cuenta = (c: string) => cabeceraTexto.split(c).length - 1;
  const separador = (['|', ';', ','] as const).reduce((a, b) => (cuenta(b) > cuenta(a) ? b : a));
  const decimalComa = separador === ';';
  const cabecera = partirLinea(cabeceraTexto, separador).map((c) => c.trim());
  const indice = new Map(cabecera.map((c, i) => [c, i]));

  const esVenta = COLUMNAS_VENTA.every((c) => indice.has(c));
  const esCompra = COLUMNAS_COMPRA.every((c) => indice.has(c));
  if (!esVenta && !esCompra) {
    throw new ErrorArchivoSire(
      'No se reconoce el formato: el archivo no es una propuesta de compras (RCE) ni de ventas (RVIE) de SIRE. Revisa que la primera fila tenga los títulos de las columnas tal como vienen de SIRE.',
    );
  }
  const registro: Registro = esVenta ? 'VENTA' : 'COMPRA';
  const columnaRuc = registro === 'VENTA' ? 'Ruc' : 'RUC';
  for (const c of ['CAR SUNAT', 'Periodo', 'Fecha de emisión', 'Tipo CP/Doc.', 'Serie del CDP', 'Nro CP o Doc. Nro Inicial (Rango)', 'Total CP', 'Moneda', columnaRuc]) {
    if (!indice.has(c)) throw new ErrorArchivoSire(`Al archivo le falta la columna «${c}». No se cargó nada: usa el archivo completo descargado de SIRE.`);
  }
  const columnaContraparte = registro === 'VENTA' ? 'Apellidos Nombres/ Razón Social' : 'Apellidos Nombres/ Razón  Social';
  const sumandos = SUMANDOS_TOTAL[registro].filter((c) => indice.has(c));

  const comprobantes: ComprobanteSire[] = [];
  const errores: ErrorFila[] = [];
  const avisos: ErrorFila[] = [];
  const carsVistos = new Set<string>();
  const rucs = new Set<string>();
  const periodos = new Set<string>();
  let filasLeidas = 0;

  for (let n = 1; n < lineas.length; n++) {
    if (lineas[n].trim() === '') continue;
    const fila = n + 1;
    const campos = partirLinea(lineas[n], separador);
    if (campos.every((c) => c.trim() === '')) continue;
    const origen: Record<string, string> = {};
    cabecera.forEach((c, i) => {
      origen[c] = (campos[i] ?? '').trim();
    });
    const v = (c: string) => origen[c] ?? '';
    if (!v('CAR SUNAT') && !v('Tipo CP/Doc.') && !v('Fecha de emisión') && !v('Serie del CDP')) {
      avisos.push({ fila, mensaje: 'No es un comprobante (por ejemplo, una fila de totales agregada en Excel): no se carga.' });
      continue;
    }
    filasLeidas++;
    const carLeido = v('CAR SUNAT');
    let carFila: string | undefined = carLeido && !CIENTIFICO.test(carLeido) ? carLeido : undefined;
    try {
      if (campos.length < cabecera.length - 1) throw new Error('la fila tiene menos columnas que la cabecera');
      const rucPropio = v(columnaRuc);
      if (!rucPropio) throw new Error('falta el RUC de la empresa');
      if (CIENTIFICO.test(rucPropio)) throw new Error(MENSAJE_CIENTIFICO(columnaRuc, rucPropio));
      if (!v('Periodo')) throw new Error('falta el periodo');

      // Excel quita los ceros a la izquierda de los códigos numéricos.
      const tipoLeido = v('Tipo CP/Doc.');
      const tipo = /^\d$/.test(tipoLeido) ? `0${tipoLeido}` : tipoLeido;
      if (!/^\d{2}$/.test(tipo)) throw new Error('falta el tipo de comprobante');
      const serieLeida = v('Serie del CDP').toUpperCase();
      // En DUA, courier y demás importaciones la serie es el código de aduana (3 dígitos): no se completa.
      const serie = /^\d{1,3}$/.test(serieLeida) && !TIPOS_ADUANA.has(tipo) ? serieLeida.padStart(4, '0') : serieLeida;
      const numero = v('Nro CP o Doc. Nro Inicial (Rango)');
      if (!serie) throw new Error('falta la serie del comprobante');
      if (!numero) throw new Error('falta el número del comprobante');
      const tipoDoc = v('Tipo Doc Identidad');
      let nroDoc = v('Nro Doc Identidad');
      if (tipoDoc === '1' && /^\d{1,7}$/.test(nroDoc)) nroDoc = nroDoc.padStart(8, '0');

      // El CAR de SUNAT es RUC del emisor + tipo + serie + número (verificado con propuestas reales de RCE y RVIE);
      // el courier (53) empieza con el RUC propio. En las demás importaciones (DUA y similares) no se comprueba.
      const emisor = registro === 'COMPRA' ? nroDoc : rucPropio;
      const carEsperado = TIPOS_ADUANA.has(tipo) ? null : `${emisor}${tipo}${serie.padStart(4, '0')}${numero.padStart(10, '0')}`;
      let car = carLeido;
      if (!car) throw new Error('falta el CAR');
      if (CIENTIFICO.test(car)) {
        if (!carEsperado || CIENTIFICO.test(emisor) || !coincideCientifico(carEsperado, car)) throw new Error(MENSAJE_CIENTIFICO('CAR SUNAT', car));
        car = carEsperado;
        carFila = car;
      }
      if (registro === 'COMPRA' && !TIPOS_ADUANA.has(tipo) && CIENTIFICO.test(nroDoc)) {
        const desdeCar = car.slice(0, 11);
        if (!coincideCientifico(desdeCar, nroDoc)) throw new Error(MENSAJE_CIENTIFICO('Nro Doc Identidad', nroDoc));
        nroDoc = desdeCar;
      } else if (CIENTIFICO.test(nroDoc)) {
        throw new Error(MENSAJE_CIENTIFICO('Nro Doc Identidad', nroDoc));
      }
      if (carsVistos.has(car)) throw new Error(`el CAR ${car} está repetido en el archivo`);
      if (tipo !== '53' && tipoDoc === '6' && !/^\d{11}$/.test(nroDoc)) throw new Error('el RUC del proveedor o cliente no es válido');
      if (registro === 'COMPRA' && tipo !== '53' && !nroDoc) throw new Error('falta el RUC del proveedor');
      const carCoincide = tipo === '53'
        ? car.startsWith(`${rucPropio}53`)
        : TIPOS_ADUANA.has(tipo) || car === `${registro === 'COMPRA' ? nroDoc : rucPropio}${tipo}${serie.padStart(4, '0')}${numero.padStart(10, '0')}`;
      if (!carCoincide) {
        throw new Error('el RUC, el tipo, la serie o el número no coinciden con el CAR de SUNAT: la fila fue modificada. Descarga el archivo de nuevo de SIRE');
      }

      const monedaLeida = v('Moneda').toUpperCase();
      const tipoCambio = Number(normalizarNumero(v(registro === 'VENTA' ? 'Tipo Cambio' : 'Tipo de Cambio'), decimalComa) || '1');
      if (!(tipoCambio > 0)) throw new Error('tipo de cambio no válido');
      if (!monedaLeida && tipoCambio !== 1) throw new Error(`falta la moneda: el tipo de cambio (${tipoCambio}) indica moneda extranjera`);
      const moneda = monedaLeida || 'PEN';
      if (moneda !== 'PEN' && tipoCambio === 1) throw new Error(`comprobante en ${moneda} sin tipo de cambio`);
      const crudo = (col: string) => aCentimos(v(col), decimalComa);
      const c = (col: string) => convertir(crudo(col), tipoCambio, moneda);

      if (!v('Total CP')) throw new Error('falta el total del comprobante');
      const totalOriginal = crudo('Total CP');
      const suma = sumandos.reduce((acc, col) => acc + (col.startsWith('Dscto') ? -Math.abs(crudo(col)) : crudo(col)), 0);
      if (Math.abs(suma - totalOriginal) > TOLERANCIA_TOTAL) {
        const soles = (x: number) => (x / 100).toFixed(2);
        throw new Error(`el total (${soles(totalOriginal)}) no cuadra con la suma de sus importes (${soles(suma)}): revisa si se borró o cambió algún importe`);
      }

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
      const total = convertir(totalOriginal, tipoCambio, moneda);
      // Las notas de crédito restan: si SUNAT las informa en positivo, se cambia el signo de todos sus importes.
      const signo = TIPOS_NOTA_CREDITO.has(tipo) && total > 0 ? -1 : 1;
      const s = (x: number) => (x === 0 ? 0 : x * signo);
      const razon = base !== 0 ? Math.abs(igv / base) : 0;
      const tasaIgv = base !== 0 && razon > 0.095 && razon < 0.105 ? 10 : 18;

      const tipoModLeido = v('Tipo CP Modificado');
      const tipoMod = /^\d$/.test(tipoModLeido) ? `0${tipoModLeido}` : tipoModLeido;
      comprobantes.push({
        fila,
        car,
        tipoComprobante: tipo,
        serie,
        numero,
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
      rucs.add(rucPropio);
      periodos.add(v('Periodo'));
    } catch (e) {
      errores.push({ fila, mensaje: (e as Error).message, ...(carFila ? { car: carFila } : {}) });
    }
  }

  if (rucs.size > 1) throw new ErrorArchivoSire('El archivo mezcla comprobantes de varias empresas.');
  if (periodos.size > 1) throw new ErrorArchivoSire('El archivo mezcla comprobantes de varios periodos.');
  return {
    registro,
    formato: separador === '|' ? 'TXT' : 'CSV',
    versionLayout: `SIRE-${registro === 'VENTA' ? 'RVIE' : 'RCE'}-${cabecera.length}C${separador === ';' ? '-EXCEL' : ''}`,
    ruc: [...rucs][0] ?? null,
    periodo: [...periodos][0] ?? null,
    filasLeidas,
    comprobantes,
    errores,
    avisos,
  };
}
