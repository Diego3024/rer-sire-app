-- A14 · Reglas versionadas y gestión de excepciones (RF-09, RF-10, RF-11, RF-12, RF-23).
-- Las reglas solo generan alertas: ningún comprobante cambia de estado sin una acción humana.

-- Cada cambio de una regla crea una versión nueva; la anterior queda cerrada con su fecha de fin.
CREATE TABLE regla (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  codigo        varchar(20) NOT NULL,
  version       integer NOT NULL CHECK (version > 0),
  registro      varchar(6) NOT NULL CHECK (registro IN ('COMPRA', 'VENTA', 'AMBOS')),
  nombre        varchar(120) NOT NULL,
  descripcion   text NOT NULL,
  severidad     varchar(8) NOT NULL CHECK (severidad IN ('CRITICA', 'ALTA', 'MEDIA', 'INFO')),
  activa        boolean NOT NULL DEFAULT true,
  parametros    jsonb NOT NULL DEFAULT '{}'::jsonb,
  estado        varchar(12) NOT NULL DEFAULT 'VIGENTE' CHECK (estado IN ('PROPUESTA', 'VIGENTE', 'REEMPLAZADA', 'RECHAZADA')),
  vigente_desde timestamptz,
  vigente_hasta timestamptz,
  motivo        text NOT NULL,
  creado_por    uuid REFERENCES usuario (id),
  creado_en     timestamptz NOT NULL DEFAULT now(),
  aprobado_por  uuid REFERENCES usuario (id),
  aprobado_en   timestamptz,
  UNIQUE (codigo, version)
);
CREATE UNIQUE INDEX regla_una_vigente ON regla (codigo) WHERE estado = 'VIGENTE';
CREATE UNIQUE INDEX regla_una_propuesta ON regla (codigo) WHERE estado = 'PROPUESTA';

-- Versión 1 de las reglas validadas con el contador (A03, RF-09 y RF-10).
INSERT INTO regla (codigo, version, registro, nombre, descripcion, severidad, parametros, vigente_desde, motivo) VALUES
  ('DUPLICADO', 1, 'AMBOS', 'Posible duplicado',
   'El mismo tipo, serie y número del mismo proveedor o cliente aparece más de una vez en la empresa.', 'ALTA', '{}', now(), 'Versión inicial validada en A03'),
  ('NO_HABIDO', 1, 'COMPRA', 'Proveedor observado por SUNAT',
   'El proveedor figura como No Habido o con RUC no activo en la lista de proveedores observados.', 'CRITICA', '{}', now(), 'Versión inicial validada en A03'),
  ('RUC_INVALIDO', 1, 'AMBOS', 'RUC con dígito verificador inválido',
   'El RUC de la contraparte no pasa la validación del dígito verificador.', 'ALTA', '{}', now(), 'Versión inicial validada en A03'),
  ('NC_MAYOR', 1, 'AMBOS', 'Nota de crédito mayor al comprobante',
   'La nota de crédito resta más que el total del comprobante que modifica.', 'ALTA', '{}', now(), 'Versión inicial validada en A03'),
  ('NC_SIN_ORIGEN', 1, 'AMBOS', 'Nota sin comprobante de origen',
   'La nota de crédito o débito modifica un comprobante que no está cargado en el sistema.', 'MEDIA', '{}', now(), 'Versión inicial validada en A03'),
  ('IGV_DESCUADRE', 1, 'AMBOS', 'IGV distinto de la base por la tasa',
   'El IGV informado se aparta de la base por la tasa (18 % o 10 %) en más de la tolerancia. Suele venir del tipo de cambio o de redondeos.', 'MEDIA', '{"tolerancia": 1.00}', now(), 'Versión inicial validada en A03'),
  ('MONEDA_EXTRANJERA', 1, 'AMBOS', 'Comprobante en moneda extranjera',
   'Se convirtió a soles con el tipo de cambio de SIRE. Verifica que el tipo de cambio corresponda a la fecha de emisión.', 'INFO', '{}', now(), 'Versión inicial validada en A03'),
  ('MONTO_INUSUAL', 1, 'COMPRA', 'Compra con monto inusual',
   'El total pasa el umbral o es varias veces mayor al promedio de compras del mes.', 'MEDIA', '{"umbral": 10000, "multiplo": 5, "minimo_comprobantes": 5}', now(), 'Versión inicial validada en A03'),
  ('SIN_CREDITO', 1, 'COMPRA', 'Posible gasto personal o sin crédito fiscal',
   'Boleta de venta o ticket: no da derecho a crédito fiscal y puede ser un gasto personal.', 'MEDIA', '{"tipos": ["03", "12"]}', now(), 'Versión inicial validada en A03'),
  ('FECHA_PERIODO', 1, 'AMBOS', 'Fecha fuera del mes',
   'La fecha de emisión no corresponde al mes. En compras puede anotarse dentro de los 12 meses siguientes.', 'INFO', '{"meses_plazo": 12}', now(), 'Versión inicial validada en A03'),
  ('IMPORTACION', 1, 'COMPRA', 'Importación (DUA o courier)',
   'Va en las casillas de importaciones del Formulario Virtual 621.', 'INFO', '{}', now(), 'Versión inicial validada en A03'),
  ('IGV_10', 1, 'AMBOS', 'IGV de 10 %',
   'Tasa reducida para restaurantes y hoteles MYPE (Ley 31556).', 'INFO', '{}', now(), 'Versión inicial validada en A03'),
  ('ANULADO', 1, 'VENTA', 'Comprobante anulado o sin importe',
   'SUNAT lo informa como anulado o de baja, o todos sus importes son cero.', 'ALTA', '{}', now(), 'Versión inicial validada en A03'),
  ('CORRELATIVO', 1, 'VENTA', 'Salto de correlativo',
   'Faltan números entre este comprobante y el anterior de la misma serie.', 'MEDIA', '{}', now(), 'Versión inicial validada en A03');

-- Proveedores observados (No Habido, baja de oficio…), los registra el contador o el administrador.
CREATE TABLE proveedor_observado (
  ruc          char(11) PRIMARY KEY,
  condicion    varchar(30) NOT NULL,
  fuente       varchar(120) NOT NULL,
  registrado_por uuid NOT NULL REFERENCES usuario (id),
  registrado_en  timestamptz NOT NULL DEFAULT now()
);

-- Alertas: se recalculan con las reglas vigentes; cada una apunta a la versión exacta que la generó.
CREATE TABLE alerta (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  comprobante_id uuid NOT NULL REFERENCES comprobante (id) ON DELETE CASCADE,
  cliente_id     uuid NOT NULL REFERENCES cliente (id),
  periodo_id     uuid NOT NULL REFERENCES periodo (id),
  regla_id       uuid NOT NULL REFERENCES regla (id),
  mensaje        text NOT NULL,
  creado_en      timestamptz NOT NULL DEFAULT now(),
  UNIQUE (comprobante_id, regla_id)
);
CREATE INDEX alerta_periodo_idx ON alerta (cliente_id, periodo_id);

ALTER TABLE alerta ENABLE ROW LEVEL SECURITY;
ALTER TABLE alerta FORCE ROW LEVEL SECURITY;
CREATE POLICY alerta_aislamiento ON alerta
  USING (app_cliente_visible(cliente_id)) WITH CHECK (app_cliente_visible(cliente_id));

GRANT SELECT, INSERT, UPDATE ON regla TO rer_app;
GRANT SELECT, INSERT, DELETE ON proveedor_observado TO rer_app;
GRANT SELECT, INSERT, DELETE ON alerta TO rer_app;
-- RF-23: eliminación definitiva de un comprobante (la bitácora conserva la línea).
GRANT DELETE ON comprobante TO rer_app;
