import { calcularLiquidacion, compararConSunat, MANUALES_VACIOS, type DatosManualesLiquidacion, type EntradaLiquidacion } from '@rer/compartido';
import type { PoolClient } from 'pg';

const MESES_PRORRATA = 12;

function mesesAtras(anioMes: string, n: number): string {
  const fecha = new Date(Number(anioMes.slice(0, 4)), Number(anioMes.slice(4, 6)) - 1 - n, 1);
  return `${fecha.getFullYear()}${String(fecha.getMonth() + 1).padStart(2, '0')}`;
}

export interface DatosGuardados {
  existe: boolean;
  manuales: DatosManualesLiquidacion;
  sunat: Record<string, number>;
  actualizadoPor: string | null;
  actualizadoEn: string | null;
}

export async function leerGuardado(db: PoolClient, periodoId: string): Promise<DatosGuardados> {
  const { rows } = await db.query(
    `SELECT l.saldo_favor_anterior::float AS "saldoFavorAnterior", l.percepciones_mes::float AS "percepcionesMes",
            l.percepciones_anteriores::float AS "percepcionesAnteriores", l.retenciones_mes::float AS "retencionesMes",
            l.retenciones_anteriores::float AS "retencionesAnteriores", l.pagos_previos::float AS "pagosPrevios",
            l.intereses::float AS intereses, l.valores_sunat AS sunat, u.nombre AS "actualizadoPor", l.actualizado_en AS "actualizadoEn"
       FROM liquidacion l LEFT JOIN usuario u ON u.id = l.actualizado_por WHERE l.periodo_id = $1`,
    [periodoId],
  );
  if (!rows[0]) return { existe: false, manuales: { ...MANUALES_VACIOS }, sunat: {}, actualizadoPor: null, actualizadoEn: null };
  const { sunat, actualizadoPor, actualizadoEn, ...manuales } = rows[0];
  return { existe: true, manuales, sunat: sunat ?? {}, actualizadoPor, actualizadoEn };
}

/**
 * Suma los comprobantes del mes para el FV 621. Cuentan las compras y ventas «Contabilizadas»; las excluidas y las
 * que siguen «Por revisar» no entran. Las notas de crédito ya están en negativo; las que modifican un comprobante
 * de un mes anterior van a las casillas 102 y 103.
 * Si el mes aún no tiene valores manuales guardados, arrastra automáticamente desde el mes anterior el saldo a favor
 * (145), percepciones no aplicadas (168) y retenciones no aplicadas (176), encadenando desde el primer mes registrado.
 */
export async function calcularDelMes(db: PoolClient, clienteId: string, periodoId: string, anioMes: string, profundidad = 0): Promise<{
  entrada: EntradaLiquidacion;
  prorrata: number | null;
  resultado: ReturnType<typeof calcularLiquidacion>;
  comparacion: ReturnType<typeof compararConSunat>;
  criticas: number;
  alertas: string[];
  conteo: { compras: number; ventas: number; comprasPorRevisar: number; ventasPorRevisar: number };
  guardado: DatosGuardados;
  arrastradoDe: string | null;
}> {
  const ventas = await db.query(
    `WITH v AS (
       SELECT c.*, (c.total < 0 AND c.doc_modificado ->> 'fecha' ~ '^\\d{4}-\\d{2}-\\d{2}$'
                    AND replace(left(c.doc_modificado ->> 'fecha', 7), '-', '') < $3) AS anterior
         FROM comprobante c
        WHERE c.cliente_id = $1 AND c.periodo_id = $2 AND c.registro = 'VENTA' AND c.estado_revision = 'CONTABILIZADA')
     SELECT coalesce(sum(CASE WHEN NOT anterior THEN base_gravada END), 0)::float AS "baseGravada",
            coalesce(sum(CASE WHEN anterior THEN -base_gravada END), 0)::float AS "ncAnterioresBase",
            coalesce(sum(CASE WHEN anterior THEN -igv END), 0)::float AS "ncAnterioresIgv",
            coalesce(sum(exonerado + inafecto), 0)::float AS "noGravadas",
            coalesce(sum(valor_exportacion), 0)::float AS exportacion,
            count(*)::int AS cantidad,
            count(*) FILTER (WHERE tasa_igv = 10)::int AS "tasaDiez"
       FROM v`,
    [clienteId, periodoId, anioMes],
  );
  const compras = await db.query(
    `SELECT coalesce(sum(base_dg) FILTER (WHERE NOT es_importacion AND tasa_igv <> 10), 0)::float AS "dgBase",
            coalesce(sum(base_dg) FILTER (WHERE NOT es_importacion AND tasa_igv = 10), 0)::float AS "especialBase",
            coalesce(sum(igv_dg) FILTER (WHERE NOT es_importacion AND tasa_igv = 10), 0)::float AS "especialIgv",
            coalesce(sum(base_dgng) FILTER (WHERE NOT es_importacion), 0)::float AS "dgngBase",
            coalesce(sum(base_dng) FILTER (WHERE NOT es_importacion), 0)::float AS "dngBase",
            coalesce(sum(no_gravado), 0)::float AS "noGravadas",
            coalesce(sum(base_dg) FILTER (WHERE es_importacion), 0)::float AS "importacionDgBase",
            coalesce(sum(igv_dg) FILTER (WHERE es_importacion), 0)::float AS "importacionDgIgv",
            coalesce(sum(base_dgng) FILTER (WHERE es_importacion), 0)::float AS "importacionDgngBase",
            coalesce(sum(igv_dgng) FILTER (WHERE es_importacion), 0)::float AS "importacionDgngIgv",
            coalesce(sum(base_dng) FILTER (WHERE es_importacion), 0)::float AS "importacionDngBase",
            count(*)::int AS cantidad
       FROM comprobante
      WHERE cliente_id = $1 AND periodo_id = $2 AND registro = 'COMPRA' AND estado_revision = 'CONTABILIZADA'`,
    [clienteId, periodoId],
  );
  const pendientes = await db.query<{ registro: string; cantidad: number }>(
    `SELECT registro, count(*)::int AS cantidad FROM comprobante
      WHERE cliente_id = $1 AND periodo_id = $2 AND estado_revision = 'POR_REVISAR' GROUP BY registro`,
    [clienteId, periodoId],
  );

  const { cantidad: cantVentas, tasaDiez, ...v } = ventas.rows[0];
  const { cantidad: cantCompras, ...c } = compras.rows[0];

  let prorrata: number | null = null;
  if (c.dgngBase > 0 || c.importacionDgngBase > 0) {
    const historia = await db.query<{ gravadas: number; noGravadas: number }>(
      `SELECT sum(c.base_gravada + c.valor_exportacion)::float AS gravadas, sum(c.exonerado + c.inafecto)::float AS "noGravadas"
         FROM comprobante c JOIN periodo p ON p.id = c.periodo_id
        WHERE c.cliente_id = $1 AND c.registro = 'VENTA' AND c.estado_revision = 'CONTABILIZADA'
          AND p.anio_mes BETWEEN $2 AND $3
        GROUP BY p.anio_mes`,
      [clienteId, mesesAtras(anioMes, MESES_PRORRATA - 1), anioMes],
    );
    if (historia.rows.length >= MESES_PRORRATA) {
      const gravadas = historia.rows.reduce((s, r) => s + r.gravadas, 0);
      const total = gravadas + historia.rows.reduce((s, r) => s + r.noGravadas, 0);
      prorrata = total > 0 ? Math.round((gravadas / total) * 10000) / 10000 : 0;
    }
  }

  const guardado = await leerGuardado(db, periodoId);
  let arrastradoDe: string | null = null;
  if (!guardado.existe && profundidad < 24) {
    const mesPrevio = mesesAtras(anioMes, 1);
    const { rows: prevRows } = await db.query<{ id: string }>(
      'SELECT id FROM periodo WHERE cliente_id = $1 AND anio_mes = $2',
      [clienteId, mesPrevio],
    );
    if (prevRows[0]) {
      const prev = await calcularDelMes(db, clienteId, prevRows[0].id, mesPrevio, profundidad + 1);
      const { saldoFavorSiguiente, percepcionesSiguiente, retencionesSiguiente } = prev.resultado;
      if (saldoFavorSiguiente > 0 || percepcionesSiguiente > 0 || retencionesSiguiente > 0) {
        guardado.manuales = {
          ...guardado.manuales,
          saldoFavorAnterior: saldoFavorSiguiente,
          percepcionesAnteriores: percepcionesSiguiente,
          retencionesAnteriores: retencionesSiguiente,
        };
        arrastradoDe = mesPrevio;
      }
    }
  }
  const entrada: EntradaLiquidacion = { ventas: v, compras: c, prorrata, manuales: guardado.manuales };
  const resultado = calcularLiquidacion(entrada);
  const comparacion = compararConSunat(resultado.casillas, guardado.sunat);

  const porRevisar = Object.fromEntries(pendientes.rows.map((r) => [r.registro, r.cantidad]));
  const alertas = [...resultado.alertas];
  if (porRevisar.COMPRA) alertas.unshift(`Hay ${porRevisar.COMPRA} ${porRevisar.COMPRA === 1 ? 'compra' : 'compras'} «Por revisar»: no se cuentan hasta que se contabilicen.`);
  if (porRevisar.VENTA) alertas.unshift(`Hay ${porRevisar.VENTA} ${porRevisar.VENTA === 1 ? 'venta' : 'ventas'} «Por revisar»: no se cuentan hasta que se contabilicen.`);
  if (tasaDiez) alertas.push(`${tasaDiez} ${tasaDiez === 1 ? 'venta tiene' : 'ventas tienen'} IGV de 10 %: el cálculo de la casilla 101 usa el 18 %; revísalas con el contador.`);

  return {
    entrada,
    prorrata,
    resultado,
    comparacion,
    criticas: comparacion.filter((x) => x.critica).length,
    alertas,
    conteo: { compras: cantCompras, ventas: cantVentas, comprasPorRevisar: porRevisar.COMPRA ?? 0, ventasPorRevisar: porRevisar.VENTA ?? 0 },
    guardado,
    arrastradoDe,
  };
}
