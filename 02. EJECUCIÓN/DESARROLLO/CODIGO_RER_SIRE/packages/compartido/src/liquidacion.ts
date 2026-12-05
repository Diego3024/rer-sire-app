/**
 * A17 · Liquidación mensual del Formulario Virtual 621 para empresas del RER (RF-13 y RF-14).
 * Casillas en soles enteros: cada casilla se redondea por separado, como en el formulario.
 * IGV: 101 y 108 son la base por 18 %; 184 = 140 − 145; 188 = 184 − percepciones − retenciones − pagos + intereses.
 * Renta RER: 301 ingresos netos → 312 al 1.5 % → 304.
 */

export function redondearEntero(valor: number): number {
  const normalizado = Math.round(valor * 10000) / 10000;
  return Math.sign(normalizado) * Math.round(Math.abs(normalizado));
}

export interface EntradaLiquidacion {
  ventas: {
    baseGravada: number;
    ncAnterioresBase: number;
    ncAnterioresIgv: number;
    noGravadas: number;
    exportacion: number;
  };
  compras: {
    dgBase: number;
    especialBase: number;
    especialIgv: number;
    dgngBase: number;
    dngBase: number;
    noGravadas: number;
    importacionDgBase: number;
    importacionDgIgv: number;
    importacionDgngBase: number;
    importacionDgngIgv: number;
    importacionDngBase: number;
  };
  /** Proporción de ventas gravadas de los últimos 12 meses; null si no hay historia suficiente. */
  prorrata: number | null;
  manuales: DatosManualesLiquidacion;
}

export interface DatosManualesLiquidacion {
  saldoFavorAnterior: number;
  percepcionesMes: number;
  percepcionesAnteriores: number;
  retencionesMes: number;
  retencionesAnteriores: number;
  pagosPrevios: number;
  intereses: number;
}

export const MANUALES_VACIOS: DatosManualesLiquidacion = {
  saldoFavorAnterior: 0, percepcionesMes: 0, percepcionesAnteriores: 0, retencionesMes: 0, retencionesAnteriores: 0, pagosPrevios: 0, intereses: 0,
};

export interface CasillaFv621 {
  codigo: string;
  nombre: string;
  grupo: 'Ventas' | 'Compras' | 'Resultado del IGV' | 'Percepciones y retenciones' | 'Renta RER';
  /** Se compara con lo que muestra SUNAT (RF-14). */
  comparable: boolean;
}

const c = (codigo: string, nombre: string, grupo: CasillaFv621['grupo'], comparable = true): CasillaFv621 => ({ codigo, nombre, grupo, comparable });

export const CASILLAS_FV621: CasillaFv621[] = [
  c('100', 'Ventas netas gravadas (base)', 'Ventas'),
  c('101', 'IGV de las ventas gravadas', 'Ventas'),
  c('102', 'Descuentos y devoluciones de meses anteriores (base)', 'Ventas'),
  c('103', 'IGV de los descuentos y devoluciones', 'Ventas'),
  c('105', 'Ventas no gravadas (exoneradas e inafectas)', 'Ventas'),
  c('106', 'Exportaciones facturadas', 'Ventas'),
  c('131', 'IGV de las ventas (101 − 103)', 'Ventas'),
  c('107', 'Compras gravadas para ventas gravadas (base)', 'Compras'),
  c('108', 'IGV de esas compras', 'Compras'),
  c('110', 'Compras gravadas para ventas gravadas y no gravadas (base)', 'Compras'),
  c('111', 'IGV con derecho a crédito por prorrata', 'Compras'),
  c('113', 'Compras gravadas para ventas no gravadas (base)', 'Compras'),
  c('114', 'Importaciones para ventas gravadas (base)', 'Compras'),
  c('115', 'IGV de esas importaciones', 'Compras'),
  c('116', 'Importaciones para ventas gravadas y no gravadas (base)', 'Compras'),
  c('117', 'IGV de esas importaciones con prorrata', 'Compras'),
  c('119', 'Importaciones para ventas no gravadas (base)', 'Compras'),
  c('120', 'Compras no gravadas', 'Compras'),
  c('156', 'Compras con tasa especial de 10 % (base)', 'Compras'),
  c('157', 'IGV de las compras con tasa especial', 'Compras'),
  c('178', 'Total crédito fiscal (108 + 111 + 115 + 117 + 157)', 'Compras'),
  c('140', 'Impuesto resultante o saldo a favor (131 − 178)', 'Resultado del IGV'),
  c('145', 'Saldo a favor del mes anterior', 'Resultado del IGV'),
  c('184', 'Tributo a pagar o saldo a favor', 'Resultado del IGV'),
  c('171', 'Percepciones del mes', 'Percepciones y retenciones'),
  c('168', 'Percepciones de meses anteriores', 'Percepciones y retenciones'),
  c('179', 'Retenciones del mes', 'Percepciones y retenciones'),
  c('176', 'Retenciones de meses anteriores', 'Percepciones y retenciones'),
  c('185', 'Pagos previos del IGV', 'Percepciones y retenciones'),
  c('187', 'Intereses moratorios', 'Percepciones y retenciones'),
  c('188', 'IGV total a pagar', 'Percepciones y retenciones'),
  c('301', 'Ingresos netos del mes', 'Renta RER'),
  c('312', 'Renta RER (1.5 %)', 'Renta RER'),
  c('304', 'Renta total a pagar', 'Renta RER'),
];

export interface ResultadoLiquidacion {
  casillas: Record<string, number>;
  saldoFavorSiguiente: number;
  percepcionesSiguiente: number;
  retencionesSiguiente: number;
  totalAPagar: number;
  alertas: string[];
}

export function calcularLiquidacion(e: EntradaLiquidacion): ResultadoLiquidacion {
  const r = redondearEntero;
  const alertas: string[] = [];
  const m = e.manuales;

  const c100 = r(e.ventas.baseGravada);
  const c101 = r(c100 * 0.18);
  const c102 = r(e.ventas.ncAnterioresBase);
  const c103 = r(e.ventas.ncAnterioresIgv);
  const c105 = r(e.ventas.noGravadas);
  const c106 = r(e.ventas.exportacion);
  const c131 = Math.max(0, c101 - c103);

  const c107 = r(e.compras.dgBase);
  const c108 = r(c107 * 0.18);
  const c110 = r(e.compras.dgngBase);
  const c113 = r(e.compras.dngBase);
  const c114 = r(e.compras.importacionDgBase);
  const c115 = r(e.compras.importacionDgIgv);
  const c116 = r(e.compras.importacionDgngBase);
  const c119 = r(e.compras.importacionDngBase);
  const c120 = r(e.compras.noGravadas);
  const c156 = r(e.compras.especialBase);
  const c157 = r(e.compras.especialIgv);

  const conProrrata = c110 > 0 || c116 > 0;
  const factor = conProrrata ? e.prorrata : 1;
  if (conProrrata && factor === null) {
    alertas.push('Hay compras para ventas gravadas y no gravadas, pero no hay 12 meses de ventas para calcular la prorrata: su IGV no se toma como crédito hasta que el contador lo revise.');
  }
  const c111 = factor === null ? 0 : r(c110 * 0.18 * factor);
  const c117 = factor === null ? 0 : r(e.compras.importacionDgngIgv * factor);
  const c178 = c108 + c111 + c115 + c117 + c157;

  const c140 = c131 - c178;
  const c145 = r(m.saldoFavorAnterior);
  let c184 = 0;
  let saldoFavorSiguiente = 0;
  if (c140 >= c145) {
    c184 = c140 - c145;
  } else {
    saldoFavorSiguiente = c145 - c140;
  }

  const c171 = r(m.percepcionesMes);
  const c168 = r(m.percepcionesAnteriores);
  const c179 = r(m.retencionesMes);
  const c176 = r(m.retencionesAnteriores);
  const c185 = r(m.pagosPrevios);
  const c187 = r(m.intereses);
  const totalPerc = c171 + c168;
  const percAplicadas = Math.min(c184, totalPerc);
  const percepcionesSiguiente = Math.max(0, totalPerc - percAplicadas);
  const totalRet = c179 + c176;
  const retAplicadas = Math.min(Math.max(0, c184 - percAplicadas), totalRet);
  const retencionesSiguiente = Math.max(0, totalRet - retAplicadas);
  const c188 = Math.max(0, c184 - (c171 + c168 + c179 + c176 + c185) + c187);

  const c301 = r(e.ventas.baseGravada - e.ventas.ncAnterioresBase + e.ventas.noGravadas + e.ventas.exportacion);
  const c312 = Math.max(0, r(c301 * 0.015));
  const c304 = c312;

  if (c301 < 0) alertas.push('Los ingresos netos del mes son negativos: revisa las notas de crédito.');

  return {
    casillas: {
      100: c100, 101: c101, 102: c102, 103: c103, 105: c105, 106: c106, 131: c131,
      107: c107, 108: c108, 110: c110, 111: c111, 113: c113, 114: c114, 115: c115, 116: c116, 117: c117, 119: c119, 120: c120,
      156: c156, 157: c157, 178: c178,
      140: c140, 145: c145, 184: c184,
      171: c171, 168: c168, 179: c179, 176: c176, 185: c185, 187: c187, 188: c188,
      301: c301, 312: c312, 304: c304,
    },
    saldoFavorSiguiente,
    percepcionesSiguiente,
    retencionesSiguiente,
    totalAPagar: c188 + c304,
    alertas,
  };
}

/** Diferencia mayor a S/ 1.00 frente a SUNAT = discrepancia crítica (RC-01); hasta S/ 1.00 se acepta como redondeo. */
export const TOLERANCIA_SUNAT = 1;

export interface ComparacionCasilla {
  codigo: string;
  calculado: number;
  sunat: number;
  diferencia: number;
  critica: boolean;
}

export function compararConSunat(casillas: Record<string, number>, sunat: Record<string, number>): ComparacionCasilla[] {
  return Object.entries(sunat)
    .filter(([codigo]) => codigo in casillas)
    .map(([codigo, valor]) => {
      const diferencia = Math.round((casillas[codigo] - valor) * 100) / 100;
      return { codigo, calculado: casillas[codigo], sunat: valor, diferencia, critica: Math.abs(diferencia) > TOLERANCIA_SUNAT };
    })
    .sort((a, b) => Number(a.codigo) - Number(b.codigo));
}
