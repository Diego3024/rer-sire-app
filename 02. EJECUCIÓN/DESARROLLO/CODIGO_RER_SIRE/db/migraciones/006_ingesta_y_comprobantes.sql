-- A07 §5.3 Ingesta y comprobantes · A11 importación por archivo · A12 descarga por API · SC-01 (RF-22)

-- Cada carga de compras o ventas, por archivo o por API. Antes de aplicarse queda en PREVIA,
-- con el resumen de la sincronización por CAR para que la persona lo confirme.
CREATE TABLE lote_ingesta (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  cliente_id       uuid NOT NULL REFERENCES cliente (id),
  periodo_id       uuid NOT NULL REFERENCES periodo (id),
  registro         varchar(6) NOT NULL CHECK (registro IN ('COMPRA', 'VENTA')),
  origen           varchar(7) NOT NULL CHECK (origen IN ('API', 'ARCHIVO')),
  estado           varchar(12) NOT NULL CHECK (estado IN ('EN_PROCESO', 'DESCARGADO', 'PREVIA', 'COMPLETADO', 'DESCARTADO', 'FALLIDO')),
  nombre_archivo   varchar(255),
  version_layout   varchar(20),
  hash_sha256      char(64),
  filas_leidas     integer,
  filas_rechazadas integer,
  nuevos           integer,
  se_mantienen     integer,
  excluidos_sire   integer,
  errores          jsonb NOT NULL DEFAULT '[]'::jsonb,
  filas            jsonb,
  mensaje          text,
  num_ticket       varchar(40),
  usuario_id       uuid NOT NULL REFERENCES usuario (id),
  fecha_hora       timestamptz NOT NULL DEFAULT now(),
  aplicado_en      timestamptz
);
CREATE INDEX lote_ingesta_periodo_idx ON lote_ingesta (cliente_id, periodo_id, registro, fecha_hora DESC);
CREATE INDEX lote_ingesta_hash_idx ON lote_ingesta (cliente_id, periodo_id, hash_sha256);
-- Una sola carga en curso por mes y registro (A07 §6).
CREATE UNIQUE INDEX lote_ingesta_una_en_curso ON lote_ingesta (cliente_id, periodo_id, registro)
  WHERE estado IN ('EN_PROCESO', 'DESCARGADO', 'PREVIA');

-- El archivo original, cifrado y sin modificar: evidencia del origen (A05 §6.2).
CREATE TABLE lote_archivo (
  lote_id          uuid PRIMARY KEY REFERENCES lote_ingesta (id),
  cliente_id       uuid NOT NULL REFERENCES cliente (id),
  contenido_cifrado bytea NOT NULL,
  bytes            integer NOT NULL
);

CREATE TABLE comprobante (
  id                       uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  cliente_id               uuid NOT NULL REFERENCES cliente (id),
  periodo_id               uuid NOT NULL REFERENCES periodo (id),
  lote_id                  uuid NOT NULL REFERENCES lote_ingesta (id),
  registro                 varchar(6) NOT NULL CHECK (registro IN ('COMPRA', 'VENTA')),
  car                      varchar(40) NOT NULL,
  fila_origen              integer NOT NULL,
  tipo_comprobante         char(2) NOT NULL,
  serie                    varchar(20) NOT NULL,
  numero                   varchar(20) NOT NULL,
  fecha_emision            date NOT NULL,
  fecha_vencimiento        date,
  tipo_doc_contraparte     varchar(2),
  ruc_contraparte          varchar(15),
  razon_social_contraparte varchar(200),
  moneda                   char(3) NOT NULL,
  tipo_cambio              numeric(6,3),
  base_gravada             numeric(14,2) NOT NULL,
  igv                      numeric(14,2) NOT NULL,
  no_gravado               numeric(14,2) NOT NULL,
  otros_tributos           numeric(14,2) NOT NULL,
  total                    numeric(14,2) NOT NULL,
  importe_original         numeric(14,2),
  es_importacion           boolean NOT NULL,
  tasa_igv                 numeric(4,2) NOT NULL DEFAULT 18.00,
  doc_modificado           jsonb,
  estado_sunat             varchar(10),
  estado_revision          varchar(14) NOT NULL CHECK (estado_revision IN ('POR_REVISAR', 'CONTABILIZADA', 'EXCLUIDA')),
  motivo_exclusion         text,
  decidido_por             uuid REFERENCES usuario (id),
  decidido_en              timestamptz,
  glosa                    varchar(250),
  centro_costo             varchar(60),
  clasificacion            varchar(60),
  datos_origen             jsonb NOT NULL,
  creado_en                timestamptz NOT NULL DEFAULT now(),
  CHECK (estado_revision <> 'EXCLUIDA' OR motivo_exclusion IS NOT NULL),
  UNIQUE (cliente_id, periodo_id, registro, car)
);
CREATE INDEX comprobante_lista_idx ON comprobante (cliente_id, periodo_id, registro);
CREATE INDEX comprobante_estado_idx ON comprobante (cliente_id, periodo_id, estado_revision);
CREATE INDEX comprobante_contraparte_idx ON comprobante (cliente_id, ruc_contraparte, tipo_comprobante, serie, numero);

-- Inmutabilidad de SUNAT (A07 §6, ADR-06): los datos que vienen de SIRE no se cambian.
CREATE FUNCTION comprobante_inmutable() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF (NEW.car, NEW.registro, NEW.tipo_comprobante, NEW.serie, NEW.numero, NEW.fecha_emision, NEW.ruc_contraparte,
      NEW.moneda, NEW.tipo_cambio, NEW.base_gravada, NEW.igv, NEW.no_gravado, NEW.otros_tributos, NEW.total,
      NEW.importe_original, NEW.datos_origen, NEW.cliente_id, NEW.periodo_id)
     IS DISTINCT FROM
     (OLD.car, OLD.registro, OLD.tipo_comprobante, OLD.serie, OLD.numero, OLD.fecha_emision, OLD.ruc_contraparte,
      OLD.moneda, OLD.tipo_cambio, OLD.base_gravada, OLD.igv, OLD.no_gravado, OLD.otros_tributos, OLD.total,
      OLD.importe_original, OLD.datos_origen, OLD.cliente_id, OLD.periodo_id) THEN
    RAISE EXCEPTION 'Los datos que vienen de SUNAT no se pueden modificar' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER comprobante_inmutable BEFORE UPDATE ON comprobante
  FOR EACH ROW EXECUTE FUNCTION comprobante_inmutable();

ALTER TABLE lote_ingesta ENABLE ROW LEVEL SECURITY;
ALTER TABLE lote_ingesta FORCE ROW LEVEL SECURITY;
CREATE POLICY lote_aislamiento ON lote_ingesta
  USING (app_cliente_visible(cliente_id)) WITH CHECK (app_cliente_visible(cliente_id));

ALTER TABLE lote_archivo ENABLE ROW LEVEL SECURITY;
ALTER TABLE lote_archivo FORCE ROW LEVEL SECURITY;
CREATE POLICY lote_archivo_aislamiento ON lote_archivo
  USING (app_cliente_visible(cliente_id)) WITH CHECK (app_cliente_visible(cliente_id));

ALTER TABLE comprobante ENABLE ROW LEVEL SECURITY;
ALTER TABLE comprobante FORCE ROW LEVEL SECURITY;
CREATE POLICY comprobante_aislamiento ON comprobante
  USING (app_cliente_visible(cliente_id)) WITH CHECK (app_cliente_visible(cliente_id));

GRANT SELECT, INSERT, UPDATE ON lote_ingesta, comprobante TO rer_app;
GRANT SELECT, INSERT ON lote_archivo TO rer_app;

-- El worker (A12) descarga de SIRE con las credenciales de la empresa: es el único que puede leerlas.
-- El rol rer_worker se crea en db/init; hereda los permisos de rer_app y suma la lectura de la credencial.
GRANT SELECT (valores_cifrados, clave_datos_cifrada) ON credencial_sire TO rer_worker;
GRANT UPDATE (ultimo_uso, resultado_ultimo_uso) ON credencial_sire TO rer_app;
