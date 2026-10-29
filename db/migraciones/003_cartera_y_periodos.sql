-- A07 §5.2 Cartera y periodos · A10 · SC-01 (RF-19, RF-20, RF-21)

-- RUC de 11 dígitos con dígito verificador (módulo 11 de SUNAT).
CREATE FUNCTION ruc_valido(p_ruc text) RETURNS boolean
LANGUAGE plpgsql IMMUTABLE AS $$
DECLARE
  pesos int[] := ARRAY[5, 4, 3, 2, 7, 6, 5, 4, 3, 2];
  suma  int := 0;
  dv    int;
BEGIN
  IF p_ruc IS NULL OR p_ruc !~ '^(10|15|16|17|20)[0-9]{9}$' THEN
    RETURN false;
  END IF;
  FOR i IN 1..10 LOOP
    suma := suma + substr(p_ruc, i, 1)::int * pesos[i];
  END LOOP;
  dv := 11 - (suma % 11);
  IF dv = 10 THEN dv := 0; ELSIF dv = 11 THEN dv := 1; END IF;
  RETURN dv = substr(p_ruc, 11, 1)::int;
END $$;

CREATE TABLE cliente (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ruc               char(11) NOT NULL UNIQUE CHECK (ruc_valido(ruc)),
  razon_social      varchar(200) NOT NULL,
  domicilio_fiscal  varchar(250),
  regimen           varchar(5) NOT NULL DEFAULT 'RER' CHECK (regimen = 'RER'),
  ultimo_digito_ruc smallint GENERATED ALWAYS AS (substr(ruc, 11, 1)::smallint) STORED,
  estado            varchar(10) NOT NULL DEFAULT 'ACTIVO' CHECK (estado IN ('ACTIVO', 'BAJA')),
  fecha_baja        date,
  motivo_baja       text,
  reactivado_en     timestamptz,
  reactivado_por    uuid REFERENCES usuario (id),
  creado_en         timestamptz NOT NULL DEFAULT now(),
  creado_por        uuid NOT NULL REFERENCES usuario (id),
  CHECK (estado <> 'BAJA' OR (fecha_baja IS NOT NULL AND motivo_baja IS NOT NULL))
);

CREATE TABLE asignacion (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  cliente_id    uuid NOT NULL REFERENCES cliente (id),
  usuario_id    uuid NOT NULL REFERENCES usuario (id),
  tipo          varchar(8) NOT NULL CHECK (tipo IN ('TITULAR', 'APOYO')),
  vigente_desde timestamptz NOT NULL DEFAULT now(),
  vigente_hasta timestamptz,
  motivo        text NOT NULL,
  motivo_fin    text,
  asignado_por  uuid NOT NULL REFERENCES usuario (id),
  retirado_por  uuid REFERENCES usuario (id)
);
-- Un solo titular y un solo apoyo vigentes por empresa; nadie es titular y apoyo a la vez.
CREATE UNIQUE INDEX asignacion_un_titular ON asignacion (cliente_id) WHERE tipo = 'TITULAR' AND vigente_hasta IS NULL;
CREATE UNIQUE INDEX asignacion_un_apoyo ON asignacion (cliente_id) WHERE tipo = 'APOYO' AND vigente_hasta IS NULL;
CREATE UNIQUE INDEX asignacion_usuario_unico ON asignacion (cliente_id, usuario_id) WHERE vigente_hasta IS NULL;
CREATE INDEX asignacion_usuario_vigente ON asignacion (usuario_id) WHERE vigente_hasta IS NULL;

CREATE TABLE credencial_sire (
  id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  cliente_id           uuid NOT NULL UNIQUE REFERENCES cliente (id),
  valores_cifrados     bytea NOT NULL,
  clave_datos_cifrada  bytea NOT NULL,
  registrada_por       uuid NOT NULL REFERENCES usuario (id),
  registrada_en        timestamptz NOT NULL DEFAULT now(),
  ultimo_uso           timestamptz,
  resultado_ultimo_uso varchar(20)
);

-- Cronograma de vencimientos de SUNAT por periodo y último dígito del RUC.
CREATE TABLE cronograma_vencimiento (
  anio_mes      char(6) NOT NULL CHECK (anio_mes ~ '^[0-9]{4}(0[1-9]|1[0-2])$'),
  ultimo_digito smallint NOT NULL CHECK (ultimo_digito BETWEEN 0 AND 9),
  fecha         date NOT NULL,
  PRIMARY KEY (anio_mes, ultimo_digito)
);

CREATE TABLE periodo (
  id                       uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  cliente_id               uuid NOT NULL REFERENCES cliente (id),
  anio_mes                 char(6) NOT NULL CHECK (anio_mes ~ '^[0-9]{4}(0[1-9]|1[0-2])$'),
  estado                   varchar(30) NOT NULL DEFAULT 'PENDIENTE' CHECK (estado IN (
                             'PENDIENTE', 'PROCESADO_CON_OBSERVACIONES', 'EN_REVISION_HUMANA', 'VALIDADO', 'DECLARADO')),
  fecha_vencimiento        date,
  numero_orden_declaracion varchar(20),
  creado_por_sistema       boolean NOT NULL DEFAULT false,
  creado_en                timestamptz NOT NULL DEFAULT now(),
  creado_por               uuid REFERENCES usuario (id),
  UNIQUE (cliente_id, anio_mes),
  CHECK (creado_por_sistema OR creado_por IS NOT NULL)
);

CREATE TABLE historial_estado (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  cliente_id   uuid NOT NULL REFERENCES cliente (id),
  periodo_id   uuid NOT NULL REFERENCES periodo (id),
  estado_desde varchar(30),
  estado_hacia varchar(30) NOT NULL,
  motivo       text,
  usuario_id   uuid REFERENCES usuario (id),
  fecha_hora   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX historial_estado_periodo_idx ON historial_estado (periodo_id, fecha_hora);

-- Aislamiento por cliente (ENABLE + FORCE).
ALTER TABLE cliente ENABLE ROW LEVEL SECURITY;
ALTER TABLE cliente FORCE ROW LEVEL SECURITY;
CREATE POLICY cliente_aislamiento ON cliente
  USING (app_cliente_visible(id)) WITH CHECK (app_cliente_visible(id));

ALTER TABLE asignacion ENABLE ROW LEVEL SECURITY;
ALTER TABLE asignacion FORCE ROW LEVEL SECURITY;
-- Cada usuario ve sus propias asignaciones: así la API calcula sus clientes permitidos.
CREATE POLICY asignacion_leer ON asignacion FOR SELECT
  USING (app_cliente_visible(cliente_id) OR usuario_id = app_usuario_id());
CREATE POLICY asignacion_insertar ON asignacion FOR INSERT WITH CHECK (app_cliente_visible(cliente_id));
CREATE POLICY asignacion_actualizar ON asignacion FOR UPDATE
  USING (app_cliente_visible(cliente_id)) WITH CHECK (app_cliente_visible(cliente_id));

ALTER TABLE credencial_sire ENABLE ROW LEVEL SECURITY;
ALTER TABLE credencial_sire FORCE ROW LEVEL SECURITY;
CREATE POLICY credencial_aislamiento ON credencial_sire
  USING (app_cliente_visible(cliente_id)) WITH CHECK (app_cliente_visible(cliente_id));

ALTER TABLE periodo ENABLE ROW LEVEL SECURITY;
ALTER TABLE periodo FORCE ROW LEVEL SECURITY;
CREATE POLICY periodo_aislamiento ON periodo
  USING (app_cliente_visible(cliente_id)) WITH CHECK (app_cliente_visible(cliente_id));

ALTER TABLE historial_estado ENABLE ROW LEVEL SECURITY;
ALTER TABLE historial_estado FORCE ROW LEVEL SECURITY;
CREATE POLICY historial_aislamiento ON historial_estado
  USING (app_cliente_visible(cliente_id)) WITH CHECK (app_cliente_visible(cliente_id));

GRANT SELECT, INSERT, UPDATE ON cliente, asignacion, periodo TO rer_app;
GRANT SELECT, INSERT ON historial_estado TO rer_app;
GRANT SELECT ON cronograma_vencimiento TO rer_app;
-- La aplicación nunca lee los valores cifrados de la credencial (A05 §8.4: solo el worker descifra, A12).
GRANT SELECT (id, cliente_id, registrada_por, registrada_en, ultimo_uso, resultado_ultimo_uso) ON credencial_sire TO rer_app;
GRANT INSERT, DELETE ON credencial_sire TO rer_app;

-- Mes que se abre en una fecha dada: el día 1 se abre el mes que acaba de cerrar,
-- cuyo FV 621 vence en el mes en curso.
CREATE FUNCTION periodo_a_abrir(p_fecha date) RETURNS char(6)
LANGUAGE sql IMMUTABLE AS $$
  SELECT to_char(p_fecha - interval '1 month', 'YYYYMM')
$$;

CREATE FUNCTION vencimiento_de(p_anio_mes char(6), p_ultimo_digito smallint) RETURNS date
LANGUAGE sql STABLE AS $$
  SELECT fecha FROM cronograma_vencimiento WHERE anio_mes = p_anio_mes AND ultimo_digito = p_ultimo_digito
$$;

-- Creación manual de un periodo por el practicante o el contador (A05 §5.4).
CREATE FUNCTION crear_periodo(p_cliente uuid, p_anio_mes char(6)) RETURNS uuid
LANGUAGE plpgsql AS $$
DECLARE
  v_cliente cliente%ROWTYPE;
  v_id      uuid;
BEGIN
  SELECT * INTO v_cliente FROM cliente WHERE id = p_cliente;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Empresa no encontrada' USING ERRCODE = 'P0002';
  END IF;
  IF v_cliente.estado <> 'ACTIVO' THEN
    RAISE EXCEPTION 'La empresa está dada de baja' USING ERRCODE = 'P0001';
  END IF;

  INSERT INTO periodo (cliente_id, anio_mes, fecha_vencimiento, creado_por)
  VALUES (p_cliente, p_anio_mes, vencimiento_de(p_anio_mes, v_cliente.ultimo_digito_ruc), app_usuario_id())
  RETURNING id INTO v_id;

  INSERT INTO historial_estado (cliente_id, periodo_id, estado_desde, estado_hacia, usuario_id)
  VALUES (p_cliente, v_id, NULL, 'PENDIENTE', app_usuario_id());
  INSERT INTO bitacora (cliente_id, periodo_id, usuario_id, categoria, evento, detalle)
  VALUES (p_cliente, v_id, app_usuario_id(), 'ESTADO', 'PERIODO_CREADO',
          jsonb_build_object('anio_mes', p_anio_mes, 'automatico', false));
  RETURN v_id;
END $$;

-- RF-21: el día 1 se crea el mes de cada empresa activa, en Pendiente. Es idempotente.
CREATE FUNCTION crear_periodos_del_mes(p_anio_mes char(6)) RETURNS integer
LANGUAGE plpgsql AS $$
DECLARE
  v_total integer;
BEGIN
  WITH nuevos AS (
    INSERT INTO periodo (cliente_id, anio_mes, fecha_vencimiento, creado_por_sistema)
    SELECT c.id, p_anio_mes, vencimiento_de(p_anio_mes, c.ultimo_digito_ruc), true
      FROM cliente c
     WHERE c.estado = 'ACTIVO'
    ON CONFLICT (cliente_id, anio_mes) DO NOTHING
    RETURNING id, cliente_id
  ), hist AS (
    INSERT INTO historial_estado (cliente_id, periodo_id, estado_desde, estado_hacia, motivo)
    SELECT cliente_id, id, NULL, 'PENDIENTE', 'Apertura automática del mes' FROM nuevos
  ), bit AS (
    INSERT INTO bitacora (cliente_id, periodo_id, categoria, evento, detalle)
    SELECT cliente_id, id, 'ESTADO', 'PERIODO_CREADO',
           jsonb_build_object('anio_mes', p_anio_mes, 'automatico', true)
      FROM nuevos
  )
  SELECT count(*) INTO v_total FROM nuevos;
  RETURN v_total;
END $$;

-- Máquina de estados del periodo (A05 §5.4, RF-16). Los permisos por rol los valida la API.
CREATE FUNCTION cambiar_estado_periodo(p_periodo uuid, p_hacia text, p_motivo text, p_numero_orden text)
RETURNS void
LANGUAGE plpgsql AS $$
DECLARE
  v_periodo periodo%ROWTYPE;
  v_valida  boolean;
  v_motivo  text := nullif(btrim(p_motivo), '');
BEGIN
  SELECT * INTO v_periodo FROM periodo WHERE id = p_periodo FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Periodo no encontrado' USING ERRCODE = 'P0002';
  END IF;

  v_valida := (v_periodo.estado, p_hacia) IN (
    ('PENDIENTE', 'PROCESADO_CON_OBSERVACIONES'),
    ('PENDIENTE', 'EN_REVISION_HUMANA'),
    ('PROCESADO_CON_OBSERVACIONES', 'EN_REVISION_HUMANA'),
    ('EN_REVISION_HUMANA', 'VALIDADO'),
    ('EN_REVISION_HUMANA', 'PROCESADO_CON_OBSERVACIONES'),
    ('VALIDADO', 'DECLARADO'),
    ('VALIDADO', 'EN_REVISION_HUMANA'),
    ('DECLARADO', 'EN_REVISION_HUMANA'));
  IF NOT v_valida THEN
    RAISE EXCEPTION 'No se puede pasar de % a %', v_periodo.estado, p_hacia USING ERRCODE = 'P0001';
  END IF;

  -- Devolver al practicante y reabrir exigen motivo.
  IF ((v_periodo.estado = 'EN_REVISION_HUMANA' AND p_hacia = 'PROCESADO_CON_OBSERVACIONES')
      OR (v_periodo.estado IN ('VALIDADO', 'DECLARADO') AND p_hacia = 'EN_REVISION_HUMANA'))
     AND v_motivo IS NULL THEN
    RAISE EXCEPTION 'El motivo es obligatorio' USING ERRCODE = 'P0001';
  END IF;

  UPDATE periodo
     SET estado = p_hacia,
         numero_orden_declaracion = CASE WHEN p_hacia = 'DECLARADO' THEN nullif(btrim(p_numero_orden), '')
                                         ELSE numero_orden_declaracion END
   WHERE id = p_periodo;

  INSERT INTO historial_estado (cliente_id, periodo_id, estado_desde, estado_hacia, motivo, usuario_id)
  VALUES (v_periodo.cliente_id, p_periodo, v_periodo.estado, p_hacia, v_motivo, app_usuario_id());
  INSERT INTO bitacora (cliente_id, periodo_id, usuario_id, categoria, evento, detalle)
  VALUES (v_periodo.cliente_id, p_periodo, app_usuario_id(), 'ESTADO', 'PERIODO_ESTADO_CAMBIADO',
          jsonb_build_object('anio_mes', v_periodo.anio_mes, 'desde', v_periodo.estado,
                             'hacia', p_hacia, 'motivo', v_motivo));
END $$;
