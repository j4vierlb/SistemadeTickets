#!/usr/bin/env bash
# Respaldo de PostgreSQL con pg_dump (formato custom, comprimido).
# Uso:  ./docker/scripts/backup.sh
# Variables opcionales:
#   COMPOSE_FILE    archivo compose del servicio "db"      (por defecto docker-compose.yml)
#   BACKUP_DIR      carpeta de destino                      (por defecto ./backups)
#   RETENTION_DAYS  días que se conservan los respaldos     (por defecto 7)
set -euo pipefail

# Se ejecuta siempre desde la raíz del repo, sin importar desde dónde se llame.
cd "$(dirname "${BASH_SOURCE[0]}")/../.."

COMPOSE_FILE="${COMPOSE_FILE:-docker-compose.yml}"
BACKUP_DIR="${BACKUP_DIR:-./backups}"
RETENTION_DAYS="${RETENTION_DAYS:-7}"

umask 077 # solo el dueño puede leer los respaldos
mkdir -p "$BACKUP_DIR"

final="$BACKUP_DIR/helpdesk_$(date -u +%Y%m%dT%H%M%SZ).dump"
partial="$final.partial"
trap 'rm -f "$partial"' EXIT

# El dump se escribe a un archivo temporal y solo se renombra si pg_dump terminó bien.
docker compose -f "$COMPOSE_FILE" exec -T db \
  sh -c 'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" --format=custom' > "$partial"

mv "$partial" "$final"
echo "Respaldo creado: $final ($(wc -c < "$final") bytes)"

# Retención: borra respaldos más antiguos que RETENTION_DAYS.
find "$BACKUP_DIR" -name 'helpdesk_*.dump' -type f -mtime "+$RETENTION_DAYS" -print -delete
