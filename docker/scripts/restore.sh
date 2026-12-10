#!/usr/bin/env bash
# Restaura un respaldo en una base de datos NUEVA (por defecto "helpdesk_restore").
# Uso:  ./docker/scripts/restore.sh <archivo.dump> [nombre_bd_destino]
#
# Por seguridad se niega a sobrescribir la base real (la definida en DB_NAME)
# a menos que se pase CONFIRM_OVERWRITE=yes.
set -euo pipefail

file="${1:?Uso: restore.sh <archivo.dump> [nombre_bd_destino]}"
# La ruta del respaldo se resuelve antes de cambiar de directorio.
[ -f "$file" ] && file="$(cd "$(dirname "$file")" && pwd)/$(basename "$file")"
target="${2:-helpdesk_restore}"
COMPOSE_FILE="${COMPOSE_FILE:-docker-compose.yml}"

# Se ejecuta siempre desde la raíz del repo, sin importar desde dónde se llame.
cd "$(dirname "${BASH_SOURCE[0]}")/../.."

[ -f "$file" ] || { echo "No existe el archivo: $file" >&2; exit 1; }
[[ "$target" =~ ^[a-z_][a-z0-9_]*$ ]] || { echo "Nombre de BD inválido: $target" >&2; exit 1; }

live_db="$(docker compose -f "$COMPOSE_FILE" exec -T db sh -c 'printf %s "$POSTGRES_DB"')"
if [ "$target" = "$live_db" ] && [ "${CONFIRM_OVERWRITE:-}" != "yes" ]; then
  echo "Eso sobrescribiría la base real '$live_db'. Si es lo que quieres: CONFIRM_OVERWRITE=yes $0 ..." >&2
  exit 1
fi

docker compose -f "$COMPOSE_FILE" exec -T db \
  sh -c 'dropdb -U "$POSTGRES_USER" --if-exists "$1" && createdb -U "$POSTGRES_USER" "$1"' _ "$target"

docker compose -f "$COMPOSE_FILE" exec -T db \
  sh -c 'pg_restore -U "$POSTGRES_USER" -d "$1" --exit-on-error' _ "$target" < "$file"

echo "Restaurado en la base '$target'"
