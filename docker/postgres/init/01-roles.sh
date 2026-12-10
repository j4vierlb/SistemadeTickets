#!/bin/sh
# Se ejecuta UNA vez, al crear el volumen por primera vez, como superusuario.
# Crea dos roles sin privilegios especiales:
#   migrator: dueño de la BD y del esquema; es quien ejecuta las migraciones (DDL).
#   app:      el que usa la aplicación; solo puede leer y escribir datos (DML).
set -eu

psql -v ON_ERROR_STOP=1 \
  --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" \
  -v dbname="$POSTGRES_DB" \
  -v migrator_user="$DB_MIGRATOR_USER" -v migrator_password="$DB_MIGRATOR_PASSWORD" \
  -v app_user="$DB_APP_USER" -v app_password="$DB_APP_PASSWORD" <<'EOSQL'
CREATE ROLE :"migrator_user" LOGIN PASSWORD :'migrator_password'
  NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION;
CREATE ROLE :"app_user" LOGIN PASSWORD :'app_password'
  NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION;

-- gen_random_uuid() para los UUID; se crea aquí porque requiere más privilegios que el migrator.
CREATE EXTENSION IF NOT EXISTS pgcrypto;

ALTER DATABASE :"dbname" OWNER TO :"migrator_user";
REVOKE ALL ON DATABASE :"dbname" FROM PUBLIC;
GRANT CONNECT ON DATABASE :"dbname" TO :"app_user";

-- El dueño de la BD (migrator) puede crear tablas; la app solo puede usarlas.
GRANT USAGE ON SCHEMA public TO :"app_user";

-- Toda tabla que cree el migrator da automáticamente SELECT/INSERT/UPDATE/DELETE a la app.
ALTER DEFAULT PRIVILEGES FOR ROLE :"migrator_user" IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO :"app_user";
EOSQL
