import { PoolClient } from 'pg';

/**
 * A14 · Motor de reglas (RF-09 y RF-10). Cada regla es una consulta que inserta alertas; ninguna toca el
 * estado del comprobante. Se aplican siempre las versiones vigentes y cada alerta guarda la versión exacta.
 * Parámetros de cada consulta: $1 cliente, $2 periodo, $3 regla, $4 registro (NULL = ambos), $5 parámetros.
 */
const DEL_MES = `c.cliente_id = $1 AND c.periodo_id = $2 AND ($4::text IS NULL OR c.registro = $4)`;
const soles = (campo: string) => `to_char(${campo}, 'FM999G999G990D00')`;
const documento = (t: string) => `${t}.serie || '-' || ${t}.numero`;

const CONSULTAS: Record<string, string> = {
  DUPLICADO: `
    SELECT DISTINCT ON (c.id) c.id,
           'Se repite con ' || ${documento('o')} ||
           CASE WHEN o.periodo_id = c.periodo_id THEN ' en este mes' ELSE ' cargado en ' || po.anio_mes END
      FROM comprobante c
      JOIN comprobante o ON o.cliente_id = c.cliente_id AND o.registro = c.registro AND o.id <> c.id
       AND o.tipo_comprobante = c.tipo_comprobante AND upper(o.serie) = upper(c.serie)
       AND ltrim(o.numero, '0') = ltrim(c.numero, '0')
       AND (c.registro = 'VENTA' OR coalesce(o.ruc_contraparte, '') = coalesce(c.ruc_contraparte, ''))
      JOIN periodo po ON po.id = o.periodo_id
     WHERE ${DEL_MES}
     ORDER BY c.id, (o.periodo_id = c.periodo_id) DESC`,
  NO_HABIDO: `
    SELECT c.id, 'Proveedor ' || lower(p.condicion) || ' según ' || p.fuente
      FROM comprobante c JOIN proveedor_observado p ON p.ruc = c.ruc_contraparte
     WHERE ${DEL_MES}`,
  RUC_INVALIDO: `
    SELECT c.id, 'El RUC ' || c.ruc_contraparte || ' no tiene un dígito verificador válido'
      FROM comprobante c WHERE ${DEL_MES} AND c.ruc_contraparte_valido = false`,
  NC_MAYOR: `
    SELECT c.id, 'La nota resta S/ ' || ${soles('abs(c.total)')} || ' y ' || ${documento('r')} || ' suma S/ ' || ${soles('r.total')}
      FROM comprobante c JOIN comprobante r ON r.id = c.comprobante_referencia_id
     WHERE ${DEL_MES} AND c.tipo_comprobante IN ('07', '87', '97') AND abs(c.total) > abs(r.total) + 0.005`,
  NC_SIN_ORIGEN: `
    SELECT c.id, CASE WHEN c.doc_modificado IS NULL THEN 'No indica el comprobante que modifica'
                      ELSE 'Modifica a ' || upper(c.doc_modificado ->> 'serie') || '-' || (c.doc_modificado ->> 'numero') || ', que no está cargado' END
      FROM comprobante c
     WHERE ${DEL_MES} AND c.tipo_comprobante IN ('07', '08', '87', '88', '97', '98') AND c.comprobante_referencia_id IS NULL`,
  IGV_DESCUADRE: `
    SELECT c.id, 'IGV S/ ' || ${soles('c.igv')} || '; base × ' || trim_scale(c.tasa_igv) || ' % = S/ ' || ${soles('round(c.base_gravada * c.tasa_igv / 100, 2)')}
      FROM comprobante c
     WHERE ${DEL_MES} AND c.base_gravada <> 0
       AND abs(c.igv - round(c.base_gravada * c.tasa_igv / 100, 2)) > coalesce(($5::jsonb ->> 'tolerancia')::numeric, 1)`,
  MONEDA_EXTRANJERA: `
    SELECT c.id, c.moneda || ' ' || ${soles('abs(c.importe_original)')} || ' × tipo de cambio ' || trim_scale(c.tipo_cambio) || ' = S/ ' || ${soles('abs(c.total)')}
      FROM comprobante c WHERE ${DEL_MES} AND c.moneda <> 'PEN'`,
  MONTO_INUSUAL: `
    WITH mes AS (
      SELECT avg(abs(total)) AS promedio, count(*) AS cantidad FROM comprobante c WHERE ${DEL_MES}
    )
    SELECT c.id, CASE WHEN abs(c.total) >= ($5::jsonb ->> 'umbral')::numeric
                      THEN 'Total S/ ' || ${soles('abs(c.total)')} || ', pasa el umbral de S/ ' || ${soles("($5::jsonb ->> 'umbral')::numeric")}
                      ELSE 'Total S/ ' || ${soles('abs(c.total)')} || ', ' || round(abs(c.total) / m.promedio, 1) || ' veces el promedio del mes' END
      FROM comprobante c CROSS JOIN mes m
     WHERE ${DEL_MES} AND (abs(c.total) >= ($5::jsonb ->> 'umbral')::numeric
        OR (m.cantidad >= ($5::jsonb ->> 'minimo_comprobantes')::int AND abs(c.total) > ($5::jsonb ->> 'multiplo')::numeric * m.promedio))`,
  SIN_CREDITO: `
    SELECT c.id, coalesce(t.nombre, 'Tipo ' || c.tipo_comprobante) || ': no da derecho a crédito fiscal'
      FROM comprobante c LEFT JOIN tipo_comprobante t ON t.codigo = c.tipo_comprobante
     WHERE ${DEL_MES} AND c.tipo_comprobante IN (SELECT jsonb_array_elements_text($5::jsonb -> 'tipos'))`,
  FECHA_PERIODO: `
    SELECT c.id, 'Emitido el ' || to_char(c.fecha_emision, 'DD/MM/YYYY') ||
           CASE WHEN c.registro = 'COMPRA' AND c.fecha_emision < to_date(p.anio_mes, 'YYYYMM') - make_interval(months => coalesce(($5::jsonb ->> 'meses_plazo')::int, 12))
                THEN ': pasó el plazo de ' || coalesce(($5::jsonb ->> 'meses_plazo')::int, 12) || ' meses para el crédito fiscal'
                WHEN c.fecha_emision < to_date(p.anio_mes, 'YYYYMM') THEN ', antes de este mes'
                ELSE ', después de este mes' END
      FROM comprobante c JOIN periodo p ON p.id = c.periodo_id
     WHERE ${DEL_MES} AND to_char(c.fecha_emision, 'YYYYMM') <> p.anio_mes`,
  IMPORTACION: `
    SELECT c.id, CASE c.tipo_comprobante WHEN '50' THEN 'DUA' WHEN '53' THEN 'Courier' ELSE 'Importación' END ||
           CASE WHEN c.igv = 0 THEN ' sin IGV: va como no gravada' ELSE ' con IGV' END
      FROM comprobante c WHERE ${DEL_MES} AND c.es_importacion`,
  IGV_10: `
    SELECT c.id, 'IGV de 10 %: S/ ' || ${soles('c.igv')} || ' sobre S/ ' || ${soles('c.base_gravada')}
      FROM comprobante c WHERE ${DEL_MES} AND c.tasa_igv = 10`,
  ANULADO: `
    SELECT c.id, CASE WHEN coalesce(c.estado_sunat, '1') <> '1' THEN 'SUNAT lo informa con estado ' || c.estado_sunat || ' (anulado o de baja)'
                      ELSE 'Todos sus importes están en cero' END
      FROM comprobante c
     WHERE ${DEL_MES} AND (coalesce(c.estado_sunat, '1') <> '1' OR (c.total = 0 AND c.base_gravada = 0 AND c.no_gravado = 0))`,
  CORRELATIVO: `
    WITH numerados AS (
      SELECT c.id, c.serie, c.numero::bigint AS n,
             lag(c.numero::bigint) OVER (PARTITION BY c.tipo_comprobante, upper(c.serie) ORDER BY c.numero::bigint) AS previo
        FROM comprobante c WHERE ${DEL_MES} AND c.numero ~ '^[0-9]{1,15}$'
    )
    SELECT id, CASE WHEN n - previo = 2 THEN 'Falta el número ' || (previo + 1) || ' de la serie ' || serie
                    ELSE 'Faltan los números ' || (previo + 1) || ' al ' || (n - 1) || ' de la serie ' || serie END
      FROM numerados WHERE previo IS NOT NULL AND n - previo > 1`,
};

export interface ResultadoReglas {
  reglas: Array<{ codigo: string; version: number; alertas: number }>;
  alertas: number;
}

/** Vuelve a calcular las alertas del mes con las reglas vigentes. */
export async function aplicarReglas(db: PoolClient, clienteId: string, periodoId: string): Promise<ResultadoReglas> {
  await db.query(`DELETE FROM alerta WHERE cliente_id = $1 AND periodo_id = $2`, [clienteId, periodoId]);
  const { rows: reglas } = await db.query<{ id: string; codigo: string; version: number; registro: string; parametros: unknown }>(
    `SELECT id, codigo, version, registro, parametros FROM regla WHERE estado = 'VIGENTE' AND activa ORDER BY codigo`,
  );
  const resultado: ResultadoReglas = { reglas: [], alertas: 0 };
  for (const r of reglas) {
    const consulta = CONSULTAS[r.codigo];
    if (!consulta) continue;
    const { rowCount } = await db.query(
      `INSERT INTO alerta (comprobante_id, cliente_id, periodo_id, regla_id, mensaje)
       SELECT x.id, $1, $2, $3, x.mensaje FROM (${consulta}) AS x(id, mensaje)
        WHERE $5::jsonb IS NOT NULL
       ON CONFLICT DO NOTHING`,
      [clienteId, periodoId, r.id, r.registro === 'AMBOS' ? null : r.registro, JSON.stringify(r.parametros)],
    );
    resultado.reglas.push({ codigo: r.codigo, version: r.version, alertas: rowCount ?? 0 });
    resultado.alertas += rowCount ?? 0;
  }
  return resultado;
}

export const CODIGOS_REGLA = Object.keys(CONSULTAS);
