# Fase 2 · Base de datos

## Objetivo
PostgreSQL funcionando en Docker, con el esquema versionado en migraciones, datos de prueba solo para desarrollo, privilegios mínimos y respaldos probados.

## Qué se hizo

| Requisito | Resultado | Dónde |
|---|---|---|
| PostgreSQL en Docker | Postgres 17 (alpine) con volumen persistente y healthcheck | [docker-compose.yml](../../docker-compose.yml) |
| Proyecto backend | NestJS 12, TypeScript `strict`, ESM | [backend/](../../backend/) |
| Entidades TypeORM | `users`, `refresh_tokens`, `tickets`, `ticket_status_history`, `comments` | `backend/src/**/*.entity.ts` |
| Migraciones versionadas | `InitialSchema` (generada) + `RestrictHistoryWrites` (a mano) | `backend/src/database/migrations/` |
| `synchronize` nunca activo | Fijo en `false` en las opciones compartidas | `database.options.ts` |
| UUID como identificador | `gen_random_uuid()` en todas las claves primarias | entidades |
| Índices | Estado, prioridad, categoría, `created_by`, `assigned_to`, `created_at`, compuestos en historial y comentarios | entidades / migración |
| Borrado lógico en tickets | `deleted_at` con `@DeleteDateColumn` | `ticket.entity.ts` |
| Restricciones | `CHECK` en roles, categorías, prioridades y estados; email en minúsculas; título y comentario no vacíos | entidades |
| Seeds solo desarrollo | 5 usuarios, 6 tickets con historial y 2 comentarios; se niega a correr con `NODE_ENV=production`; idempotente | `backend/src/database/seeds/seed.ts` |
| Usuario de BD con mínimos privilegios | Dos roles: `migrator` (dueño, DDL) y `app` (solo DML) | [01-roles.sh](../../docker/postgres/init/01-roles.sh) |
| Historial de solo añadir | La app no puede `UPDATE` ni `DELETE` en `ticket_status_history` | migración `RestrictHistoryWrites` |
| Respaldos | `pg_dump` + retención de 7 días, scripts y prueba de restauración | [backup-restore.md](../runbooks/backup-restore.md) |
| Puerto 5432 no expuesto | Solo se publica en `127.0.0.1` en desarrollo; en producción no se publica | `docker-compose.yml` |
| Secretos fuera del repo | Un `.env` local ignorado por git y un `.env.example` | [.env.example](../../.env.example) |

## Verificado en esta fase

- Con el rol de la app: `SELECT`/`INSERT`/`UPDATE` en tablas de negocio funcionan; `UPDATE`/`DELETE` en el historial, `DROP TABLE` y `CREATE TABLE` fallan con `permission denied`.
- Los `CHECK` rechazan un email en mayúsculas y un estado inválido.
- Seeds: segunda ejecución no duplica datos.
- Respaldo → restauración en una base nueva: conteos de filas idénticos en las 5 tablas.
- Retención: un respaldo de más de 7 días se borra y el reciente se conserva.
- `lint`, `test:ci` (5 tests de validación de entorno) y `build` pasan, y el CI de backend se activa por primera vez.

## Decisiones tomadas

| Decisión | Elegido | Alternativa | Motivo |
|---|---|---|---|
| Tests del backend | **Vitest** (por defecto en Nest 12), API casi idéntica a Jest | Migrar a Jest | Nest 12 ya no usa Jest; la sintaxis (`describe/it/expect`) y Supertest son los mismos |
| Linter | oxlint (por defecto en Nest 12) | ESLint | Viene configurado en el scaffold; más rápido |
| Reglas de datos | `varchar` + `CHECK` | Tipos `ENUM` nativos | Agregar un valor es una migración simple |
| Variables de entorno | Un solo `.env` en la raíz | `.env` por carpeta | Compose y scripts del backend comparten credenciales |
| Puerto en desarrollo | `127.0.0.1:${DB_PORT}` | No publicar | El backend corre en tu máquina durante el desarrollo |
| Índice `created_at` | Ascendente | `DESC` | Postgres lo recorre al revés sin costo |
| Telemetría del scaffold | Eliminada (NestJS Observe) | Vincularla | Servicio externo fuera del stack del proyecto |

## Pendiente / siguiente
- En tu máquina el puerto 5432 estaba ocupado por otro contenedor, así que tu `.env` local usa `DB_PORT=5433`. `.env.example` mantiene 5432.
- Falta un índice en `comments.author_id` y `ticket_status_history.changed_by`. No se usan en consultas del MVP; se agregan si aparece una consulta que los necesite.
- Cron real y copia de respaldos fuera del servidor: Fase 6.
- Para el CI de integración (Fase 3) habrá que agregar un servicio Postgres al workflow.
- Fase 3: backend seguro. Recordatorio técnico: actualizar con `update()` filtrando por dueño en vez de leer + `save()`; mapear violaciones de unicidad (`23505`) a 409.

## Cómo ejecutar esta fase en local

```bash
cp .env.example .env          # y reemplaza los "change-me"
docker compose up -d --wait   # Postgres con roles creados
cd backend && npm ci
npm run db:migrate            # aplica las migraciones
npm run db:seed               # datos de prueba (solo desarrollo)
```
