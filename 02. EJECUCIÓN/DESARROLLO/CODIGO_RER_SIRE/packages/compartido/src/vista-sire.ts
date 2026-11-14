import type { Registro } from './sire';

/**
 * Vista resumida de compras y ventas, la misma de SISCONT. Tipo de documento, documento (serie y número)
 * y tercero (documento y razón social) van en columnas fijas a la izquierda; aquí están las demás,
 * en el orden del archivo de SIRE. Sin «Nro Final (Rango)», que repite la serie y el número.
 */
export interface ColumnaSire {
  /** Título de la columna, igual al de SIRE. */
  nombre: string;
  /** Cabecera de la columna en la propuesta de SIRE. */
  clave: string;
  importe: boolean;
  /** Tramo tributario que se compara contra SUNAT y Moneda: se muestran siempre, aunque estén en cero. */
  obligatoria: boolean;
}

const col = (nombre: string, clave = nombre, importe = false, obligatoria = false): ColumnaSire => ({ nombre, clave, importe, obligatoria });
const tramo = (nombre: string, clave = nombre): ColumnaSire => col(nombre, clave, true, true);

export const COLUMNAS_RESUMIDAS: Record<Registro, ColumnaSire[]> = {
  COMPRA: [
    col('RUC'),
    col('Apellidos y Nombres o Razón social'),
    col('Fecha de emisión'),
    col('Fecha Vcto/Pago'),
    tramo('BI Gravado DG'),
    tramo('IGV / IPM DG'),
    tramo('BI Gravado DGNG'),
    tramo('IGV / IPM DGNG'),
    tramo('BI Gravado DNG'),
    tramo('IGV / IPM DNG'),
    tramo('Valor Adq. NG'),
    tramo('ISC'),
    tramo('ICBPER'),
    tramo('Otros Trib/Cargos', 'Otros Trib/ Cargos'),
    tramo('Total CP'),
    col('Moneda', 'Moneda', false, true),
  ],
  VENTA: [
    col('RUC', 'Ruc'),
    col('Razón social', 'Razon Social'),
    col('Fecha de emisión'),
    col('Fecha Vcto/Pago'),
    tramo('BI Gravada'),
    tramo('Dscto BI'),
    tramo('IGV / IPM'),
    tramo('Dscto IGV / IPM'),
    tramo('Mto Exonerado'),
    tramo('Mto Inafecto'),
    tramo('ISC'),
    tramo('BI Grav IVAP'),
    tramo('IVAP'),
    tramo('ICBPER'),
    tramo('Otros Tributos'),
    tramo('Total CP'),
    col('Moneda', 'Moneda', false, true),
  ],
};

/** Solo los importes del tramo tributario se suman en la fila de totales. */
export const columnasTotalizables = (registro: Registro) => COLUMNAS_RESUMIDAS[registro].filter((c) => c.importe && c.obligatoria);
