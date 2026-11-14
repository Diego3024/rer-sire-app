#!/bin/bash
# Roles de base de datos (A07, sección 7): rer_migracion hace el DDL, rer_app es la
# aplicación y rer_worker el proceso en segundo plano, ambos sin BYPASSRLS. Se crean la base de trabajo y la de pruebas.
set -euo pipefail

psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" <<-SQL
  CREATE ROLE rer_migracion LOGIN PASSWORD '${RER_MIGRACION_CLAVE}' BYPASSRLS;
  CREATE ROLE rer_app LOGIN PASSWORD '${RER_APP_CLAVE}' NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;
  CREATE ROLE rer_worker LOGIN PASSWORD '${RER_WORKER_CLAVE}' NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS IN ROLE rer_app;
  CREATE DATABASE rer_sire OWNER rer_migracion;
  CREATE DATABASE rer_sire_test OWNER rer_migracion;
SQL

for base in rer_sire rer_sire_test; do
  psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$base" <<-SQL
    ALTER SCHEMA public OWNER TO rer_migracion;
    REVOKE ALL ON SCHEMA public FROM PUBLIC;
    GRANT USAGE ON SCHEMA public TO rer_app;
    REVOKE ALL ON DATABASE $base FROM PUBLIC;
    GRANT CONNECT ON DATABASE $base TO rer_app, rer_worker;
SQL
done
