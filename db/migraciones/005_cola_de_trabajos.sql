-- ADR-03: cola de trabajos dentro de PostgreSQL (pg-boss). El worker crea sus tablas en este esquema.
-- pg-boss ejecuta CREATE SCHEMA IF NOT EXISTS al arrancar, y PostgreSQL exige el permiso CREATE sobre
-- la base aunque el esquema ya exista. rer_app sigue sin BYPASSRLS ni permisos sobre las tablas de negocio.
CREATE SCHEMA pgboss;
GRANT USAGE, CREATE ON SCHEMA pgboss TO rer_app;
DO $$ BEGIN EXECUTE format('GRANT CREATE ON DATABASE %I TO rer_app', current_database()); END $$;
