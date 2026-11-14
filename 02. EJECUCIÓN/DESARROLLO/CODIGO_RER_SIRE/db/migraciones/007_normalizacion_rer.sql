-- A13 · Normalización y mapeo de datos RER (RF-08, RF-26). Los importes se guardan desglosados,
-- en soles y con el signo de la operación (las notas de crédito restan), para la liquidación del FV 621.
-- Ventas: base_gravada e igv (netos de descuentos), valor_exportacion, exonerado e inafecto.
-- Compras: base e IGV según destino (DG, DGNG, DNG); base_gravada e igv son su suma.

ALTER TABLE comprobante
  ADD COLUMN valor_exportacion   numeric(14,2) NOT NULL DEFAULT 0,
  ADD COLUMN exonerado           numeric(14,2) NOT NULL DEFAULT 0,
  ADD COLUMN inafecto            numeric(14,2) NOT NULL DEFAULT 0,
  ADD COLUMN base_dg             numeric(14,2) NOT NULL DEFAULT 0,
  ADD COLUMN igv_dg              numeric(14,2) NOT NULL DEFAULT 0,
  ADD COLUMN base_dgng           numeric(14,2) NOT NULL DEFAULT 0,
  ADD COLUMN igv_dgng            numeric(14,2) NOT NULL DEFAULT 0,
  ADD COLUMN base_dng            numeric(14,2) NOT NULL DEFAULT 0,
  ADD COLUMN igv_dng             numeric(14,2) NOT NULL DEFAULT 0,
  ADD COLUMN isc                 numeric(14,2) NOT NULL DEFAULT 0,
  ADD COLUMN icbper              numeric(14,2) NOT NULL DEFAULT 0,
  ADD COLUMN ruc_contraparte_valido boolean,
  ADD COLUMN comprobante_referencia_id uuid REFERENCES comprobante (id) ON DELETE SET NULL;

CREATE INDEX comprobante_referencia_idx ON comprobante (comprobante_referencia_id) WHERE comprobante_referencia_id IS NOT NULL;

-- Tabla 10 de SUNAT: nombre del tipo de comprobante para mostrarlo sin códigos.
CREATE TABLE tipo_comprobante (
  codigo char(2) PRIMARY KEY,
  nombre varchar(120) NOT NULL,
  abreviatura varchar(20) NOT NULL
);
INSERT INTO tipo_comprobante (codigo, nombre, abreviatura) VALUES
  ('00', 'Otros', 'Otros'),
  ('01', 'Factura', 'Factura'),
  ('02', 'Recibo por honorarios', 'RH'),
  ('03', 'Boleta de venta', 'Boleta'),
  ('04', 'Liquidación de compra', 'Liq. compra'),
  ('05', 'Boleto de transporte aéreo', 'Boleto aéreo'),
  ('06', 'Carta de porte aéreo', 'Porte aéreo'),
  ('07', 'Nota de crédito', 'N. crédito'),
  ('08', 'Nota de débito', 'N. débito'),
  ('10', 'Recibo por arrendamiento', 'Arrendamiento'),
  ('11', 'Póliza emitida por bolsa de valores', 'Póliza'),
  ('12', 'Ticket o cinta de máquina registradora', 'Ticket'),
  ('13', 'Documento emitido por bancos e instituciones financieras', 'Doc. bancario'),
  ('14', 'Recibo de servicios públicos', 'Servicio público'),
  ('15', 'Boleto de transporte urbano', 'Transporte'),
  ('16', 'Boleto de viaje de transporte interprovincial', 'Boleto viaje'),
  ('18', 'Documento de administradoras de fondos de pensiones', 'AFP'),
  ('20', 'Comprobante de retención', 'Retención'),
  ('23', 'Póliza de adjudicación por remate', 'Remate'),
  ('30', 'Documento de emisores de tarjetas de crédito y débito', 'Tarjeta'),
  ('34', 'Documento del operador', 'Operador'),
  ('35', 'Documento del partícipe', 'Partícipe'),
  ('37', 'Documento de revisiones técnicas vehiculares', 'Revisión técnica'),
  ('40', 'Comprobante de percepción', 'Percepción'),
  ('46', 'Formulario de declaración y pago', 'Formulario'),
  ('48', 'Comprobante de operaciones de la Ley 29972', 'Ley 29972'),
  ('50', 'Declaración única de aduanas (DUA)', 'DUA'),
  ('52', 'Despacho simplificado de importación', 'DSI'),
  ('53', 'Declaración de mensajería o courier', 'Courier'),
  ('54', 'Liquidación de cobranza', 'Liq. cobranza'),
  ('87', 'Nota de crédito especial', 'N. crédito esp.'),
  ('88', 'Nota de débito especial', 'N. débito esp.'),
  ('91', 'Comprobante de no domiciliado', 'No domiciliado'),
  ('97', 'Nota de crédito de no domiciliado', 'N. crédito ND'),
  ('98', 'Nota de débito de no domiciliado', 'N. débito ND');
GRANT SELECT ON tipo_comprobante TO rer_app;

-- Los comprobantes cargados antes de A13 se completan desde la fila original de SIRE.
CREATE FUNCTION importe_sire(p_origen jsonb, p_columna text, p_tc numeric, p_moneda text) RETURNS numeric
LANGUAGE sql IMMUTABLE AS $$
  SELECT round(coalesce(nullif(replace(p_origen ->> p_columna, ',', ''), '')::numeric, 0)
               * CASE WHEN p_moneda = 'PEN' THEN 1 ELSE p_tc END, 2)
$$;

UPDATE comprobante SET
  valor_exportacion = importe_sire(datos_origen, 'Valor Facturado Exportación', tipo_cambio, moneda),
  exonerado = importe_sire(datos_origen, 'Mto Exonerado', tipo_cambio, moneda),
  inafecto = importe_sire(datos_origen, 'Mto Inafecto', tipo_cambio, moneda),
  base_dg = importe_sire(datos_origen, 'BI Gravado DG', tipo_cambio, moneda),
  igv_dg = importe_sire(datos_origen, 'IGV / IPM DG', tipo_cambio, moneda),
  base_dgng = importe_sire(datos_origen, 'BI Gravado DGNG', tipo_cambio, moneda),
  igv_dgng = importe_sire(datos_origen, 'IGV / IPM DGNG', tipo_cambio, moneda),
  base_dng = importe_sire(datos_origen, 'BI Gravado DNG', tipo_cambio, moneda),
  igv_dng = importe_sire(datos_origen, 'IGV / IPM DNG', tipo_cambio, moneda),
  isc = importe_sire(datos_origen, 'ISC', tipo_cambio, moneda),
  icbper = importe_sire(datos_origen, 'ICBPER', tipo_cambio, moneda),
  ruc_contraparte_valido = CASE WHEN tipo_doc_contraparte = '6' THEN ruc_valido(ruc_contraparte) END;

DROP FUNCTION importe_sire(jsonb, text, numeric, text);

-- La inmutabilidad de SUNAT cubre también el desglose.
CREATE OR REPLACE FUNCTION comprobante_inmutable() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF (NEW.car, NEW.registro, NEW.tipo_comprobante, NEW.serie, NEW.numero, NEW.fecha_emision, NEW.ruc_contraparte,
      NEW.moneda, NEW.tipo_cambio, NEW.base_gravada, NEW.igv, NEW.no_gravado, NEW.otros_tributos, NEW.total,
      NEW.importe_original, NEW.datos_origen, NEW.cliente_id, NEW.periodo_id,
      NEW.valor_exportacion, NEW.exonerado, NEW.inafecto, NEW.base_dg, NEW.igv_dg, NEW.base_dgng, NEW.igv_dgng,
      NEW.base_dng, NEW.igv_dng, NEW.isc, NEW.icbper, NEW.tasa_igv)
     IS DISTINCT FROM
     (OLD.car, OLD.registro, OLD.tipo_comprobante, OLD.serie, OLD.numero, OLD.fecha_emision, OLD.ruc_contraparte,
      OLD.moneda, OLD.tipo_cambio, OLD.base_gravada, OLD.igv, OLD.no_gravado, OLD.otros_tributos, OLD.total,
      OLD.importe_original, OLD.datos_origen, OLD.cliente_id, OLD.periodo_id,
      OLD.valor_exportacion, OLD.exonerado, OLD.inafecto, OLD.base_dg, OLD.igv_dg, OLD.base_dgng, OLD.igv_dgng,
      OLD.base_dng, OLD.igv_dng, OLD.isc, OLD.icbper, OLD.tasa_igv) THEN
    RAISE EXCEPTION 'Los datos que vienen de SUNAT no se pueden modificar' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END $$;
