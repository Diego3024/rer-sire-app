-- A17: datos que la persona ingresa para la liquidación del FV 621 y los importes que muestra SUNAT (RF-13 y RF-14).
-- Las casillas se calculan siempre desde los comprobantes; aquí solo se guarda lo que no viene de SIRE.
CREATE TABLE liquidacion (
  periodo_id              uuid PRIMARY KEY REFERENCES periodo (id) ON DELETE CASCADE,
  cliente_id              uuid NOT NULL REFERENCES cliente (id),
  saldo_favor_anterior    numeric(14,2) NOT NULL DEFAULT 0 CHECK (saldo_favor_anterior >= 0),
  percepciones_mes        numeric(14,2) NOT NULL DEFAULT 0 CHECK (percepciones_mes >= 0),
  percepciones_anteriores numeric(14,2) NOT NULL DEFAULT 0 CHECK (percepciones_anteriores >= 0),
  retenciones_mes         numeric(14,2) NOT NULL DEFAULT 0 CHECK (retenciones_mes >= 0),
  retenciones_anteriores  numeric(14,2) NOT NULL DEFAULT 0 CHECK (retenciones_anteriores >= 0),
  pagos_previos           numeric(14,2) NOT NULL DEFAULT 0 CHECK (pagos_previos >= 0),
  intereses               numeric(14,2) NOT NULL DEFAULT 0 CHECK (intereses >= 0),
  valores_sunat           jsonb NOT NULL DEFAULT '{}'::jsonb,
  actualizado_por         uuid REFERENCES usuario (id),
  actualizado_en          timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE liquidacion ENABLE ROW LEVEL SECURITY;
ALTER TABLE liquidacion FORCE ROW LEVEL SECURITY;
CREATE POLICY liquidacion_aislamiento ON liquidacion
  USING (app_cliente_visible(cliente_id)) WITH CHECK (app_cliente_visible(cliente_id));
GRANT SELECT, INSERT, UPDATE ON liquidacion TO rer_app;

ALTER TABLE bitacora DROP CONSTRAINT bitacora_categoria_check;
ALTER TABLE bitacora ADD CONSTRAINT bitacora_categoria_check CHECK (categoria IN (
  'ACCESO', 'INGESTA', 'REGLA', 'EDICION', 'REVISION',
  'ELIMINACION', 'ASIGNACION', 'ESTADO', 'SEGURIDAD', 'EMPRESA', 'LIQUIDACION', 'EXPORTACION'));
