-- A07 §7 Separación de datos entre clientes y §5.6 Auditoría.
-- La API abre cada transacción con SET LOCAL:
--   app.usuario_id           usuario que hace la petición (vacío en procesos automáticos)
--   app.alcance              'TODOS' para Contador, Administrador y procesos del sistema
--   app.clientes_permitidos  '{uuid,...}' empresas donde el practicante es titular o apoyo vigente
-- Sin contexto, las políticas devuelven 0 filas.

CREATE FUNCTION app_usuario_id() RETURNS uuid
LANGUAGE sql STABLE AS $$
  SELECT nullif(current_setting('app.usuario_id', true), '')::uuid
$$;

CREATE FUNCTION app_cliente_visible(p_cliente uuid) RETURNS boolean
LANGUAGE sql STABLE AS $$
  SELECT coalesce(current_setting('app.alcance', true), '') = 'TODOS'
      OR p_cliente = ANY (coalesce(nullif(current_setting('app.clientes_permitidos', true), ''), '{}')::uuid[])
$$;

CREATE TABLE bitacora (
  id         bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  cliente_id uuid,
  periodo_id uuid,
  usuario_id uuid,
  categoria  varchar(15) NOT NULL CHECK (categoria IN (
               'ACCESO', 'INGESTA', 'REGLA', 'EDICION', 'REVISION',
               'ELIMINACION', 'ASIGNACION', 'ESTADO', 'SEGURIDAD', 'EMPRESA')),
  evento     varchar(60) NOT NULL,
  detalle    jsonb NOT NULL DEFAULT '{}'::jsonb,
  ip         inet,
  fecha_hora timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX bitacora_cliente_periodo_idx ON bitacora (cliente_id, periodo_id, fecha_hora);
CREATE INDEX bitacora_usuario_idx ON bitacora (usuario_id, fecha_hora);

ALTER TABLE bitacora ENABLE ROW LEVEL SECURITY;
ALTER TABLE bitacora FORCE ROW LEVEL SECURITY;
-- El practicante consulta solo sus acciones; Contador y Administrador, todo (A09 §4, bitacora.ver).
CREATE POLICY bitacora_leer ON bitacora FOR SELECT
  USING (coalesce(current_setting('app.alcance', true), '') = 'TODOS' OR usuario_id = app_usuario_id());
CREATE POLICY bitacora_escribir ON bitacora FOR INSERT WITH CHECK (true);

-- Solo inserción: la aplicación no puede modificar ni borrar la bitácora.
GRANT SELECT, INSERT ON bitacora TO rer_app;
