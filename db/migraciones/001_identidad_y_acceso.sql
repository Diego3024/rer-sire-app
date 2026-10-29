-- A07 §5.1 Identidad y acceso · A09 Autenticación, roles y accesos

CREATE TABLE usuario (
  id                      uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  nombre                  varchar(120) NOT NULL,
  correo                  varchar(160) NOT NULL UNIQUE CHECK (correo = lower(correo)),
  hash_contrasena         text NOT NULL,
  debe_cambiar_contrasena boolean NOT NULL DEFAULT true,
  totp_secreto_cifrado    bytea,
  totp_activo             boolean NOT NULL DEFAULT false,
  intentos_fallidos       smallint NOT NULL DEFAULT 0,
  bloqueado_hasta         timestamptz,
  ultimo_ingreso          timestamptz,
  estado                  varchar(10) NOT NULL DEFAULT 'ACTIVO' CHECK (estado IN ('ACTIVO', 'INACTIVO')),
  creado_en               timestamptz NOT NULL DEFAULT now(),
  creado_por              uuid REFERENCES usuario (id)
);

CREATE TABLE usuario_rol (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  usuario_id   uuid NOT NULL REFERENCES usuario (id),
  rol          varchar(15) NOT NULL CHECK (rol IN ('PRACTICANTE', 'CONTADOR', 'ADMINISTRADOR')),
  otorgado_por uuid REFERENCES usuario (id),
  otorgado_en  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (usuario_id, rol)
);

CREATE TABLE sesion (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  usuario_id    uuid NOT NULL REFERENCES usuario (id),
  refresco_hash text NOT NULL,
  creada_en     timestamptz NOT NULL DEFAULT now(),
  ultimo_uso    timestamptz NOT NULL DEFAULT now(),
  expira_en     timestamptz NOT NULL,
  revocada_en   timestamptz,
  ip            inet,
  agente        text
);
CREATE INDEX sesion_usuario_idx ON sesion (usuario_id) WHERE revocada_en IS NULL;

-- Enlace de recuperación de contraseña (A09 F-05): un solo uso, 30 minutos.
CREATE TABLE recuperacion_contrasena (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  usuario_id uuid NOT NULL REFERENCES usuario (id),
  token_hash char(64) NOT NULL UNIQUE,
  expira_en  timestamptz NOT NULL,
  usado_en   timestamptz,
  creado_en  timestamptz NOT NULL DEFAULT now()
);

GRANT SELECT, INSERT, UPDATE ON usuario, usuario_rol, sesion, recuperacion_contrasena TO rer_app;
GRANT DELETE ON usuario_rol TO rer_app;
