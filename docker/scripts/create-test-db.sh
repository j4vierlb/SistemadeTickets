#!/usr/bin/env bash
# Crea la base de datos de pruebas "<DB_NAME>_test" con los MISMOS roles y privilegios que la real,
# para que los tests de integración detecten problemas de permisos. Es idempotente.
# Uso: ./docker/scripts/create-test-db.sh
set -euo pipefail

# Se ejecuta siempre desde la raíz del repo, sin importar desde dónde se llame.
cd "$(dirname "${BASH_SOURCE[0]}")/../.."

COMPOSE_FILE="${COMPOSE_FILE:-docker-compose.yml}"

docker compose -f "$COMPOSE_FILE" exec -T db sh -c \
  'psql -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d postgres \
     -v test_db="${POSTGRES_DB}_test" -v migrator="$DB_MIGRATOR_USER" -v app="$DB_APP_USER"' <<'EOSQL'
SELECT format('CREATE DATABASE %I OWNER %I', :'test_db', :'migrator')
WHERE NOT EXISTS (SELECT FROM pg_database WHERE datname = :'test_db') \gexec

\connect :"test_db"
CREATE EXTENSION IF NOT EXISTS pgcrypto;
REVOKE ALL ON DATABASE :"test_db" FROM PUBLIC;
GRANT CONNECT ON DATABASE :"test_db" TO :"app";
GRANT USAGE ON SCHEMA public TO :"app";
ALTER DEFAULT PRIVILEGES FOR ROLE :"migrator" IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO :"app";
EOSQL

echo "Base de pruebas lista"
