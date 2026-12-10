# Respaldos y restauración de PostgreSQL

## Estrategia

| Aspecto | Decisión |
|---|---|
| Herramienta | `pg_dump --format=custom` (comprimido, restaurable con `pg_restore`) |
| Frecuencia | Diaria, 03:00 hora del servidor (cron, se instala en la Fase 6) |
| Retención | 7 días (`find -mtime +7 -delete`) |
| Destino | `/var/backups/helpdesk` en el servidor, permisos `700`, archivos `600` (`umask 077`) |
| Integridad | Se escribe a `*.partial` y solo se renombra si `pg_dump` terminó bien |
| Contenido | Esquema, datos, dueños y privilegios |

Limitación conocida: los respaldos viven en el mismo servidor. Si el servidor se pierde, se pierden también. Mejora futura: copiarlos fuera del servidor (por ejemplo un bucket o Hetzner Storage Box).

## Crear un respaldo

```bash
./docker/scripts/backup.sh
# Producción:
COMPOSE_FILE=docker-compose.prod.yml BACKUP_DIR=/var/backups/helpdesk ./docker/scripts/backup.sh
```

## Programarlo con cron (Fase 6)

```cron
0 3 * * * cd /opt/helpdesk && COMPOSE_FILE=docker-compose.prod.yml BACKUP_DIR=/var/backups/helpdesk ./docker/scripts/backup.sh >> /var/log/helpdesk-backup.log 2>&1
```

## Probar la restauración (hazlo periódicamente)

Un respaldo que nunca se restauró no es un respaldo. El script restaura en una base **nueva**, sin tocar la real:

```bash
f=$(ls -t backups/helpdesk_*.dump | head -1)
./docker/scripts/restore.sh "$f"            # crea y llena la base helpdesk_restore

# Comparar filas entre la base real y la restaurada
for t in users tickets ticket_status_history comments refresh_tokens; do
  docker compose exec -T db sh -c "psql -U \$POSTGRES_USER -d \$POSTGRES_DB -Atc 'select count(*) from $t'"
  docker compose exec -T db sh -c "psql -U \$POSTGRES_USER -d helpdesk_restore -Atc 'select count(*) from $t'"
done

# Limpiar
docker compose exec -T db sh -c 'dropdb -U "$POSTGRES_USER" helpdesk_restore'
```

Resultado de la prueba (2026-12-10, datos de desarrollo): `users 5/5`, `tickets 6/6`, `ticket_status_history 15/15`, `comments 2/2`, `refresh_tokens 0/0`; el dueño de las tablas se conservó (`helpdesk_migrator`).

## Recuperación ante desastre (restaurar sobre la base real)

1. Detener el backend para que no escriba mientras se restaura: `docker compose stop backend`.
2. Restaurar sobre la base real, con confirmación explícita:
   `CONFIRM_OVERWRITE=yes ./docker/scripts/restore.sh <archivo.dump> helpdesk`
3. Levantar el backend y verificar `/health`.

El script se niega a sobrescribir la base real sin `CONFIRM_OVERWRITE=yes`.
