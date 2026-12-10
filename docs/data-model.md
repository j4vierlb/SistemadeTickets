# Modelo de datos

Identificadores en inglés; la interfaz se muestra en español. Todas las claves primarias son UUID.

## Tablas

| Tabla | Propósito |
|---|---|
| `users` | Personas del sistema, con rol, bloqueo por intentos fallidos y estado activo |
| `refresh_tokens` | Refresh tokens guardados como hash; permiten rotación y revocación en logout |
| `tickets` | Tickets, con borrado lógico (`deleted_at`) |
| `ticket_status_history` | Una fila por cada cambio de estado (auditoría de negocio) |
| `comments` | Comentarios de cada ticket |

Valores permitidos:

- `role`: `USER`, `TECHNICIAN`, `ADMIN`
- `category`: `HARDWARE`, `SOFTWARE`, `NETWORK`, `ACCOUNTS`
- `priority`: `LOW`, `MEDIUM`, `HIGH`, `CRITICAL`
- `status`: `OPEN`, `IN_PROGRESS`, `RESOLVED`, `CLOSED`

## Diagrama ER

```mermaid
erDiagram
    USERS ||--o{ TICKETS : "crea (created_by)"
    USERS |o--o{ TICKETS : "es asignado (assigned_to)"
    USERS ||--o{ COMMENTS : "escribe"
    USERS ||--o{ TICKET_STATUS_HISTORY : "realiza cambio"
    USERS ||--o{ REFRESH_TOKENS : "tiene"
    TICKETS ||--o{ COMMENTS : "tiene"
    TICKETS ||--o{ TICKET_STATUS_HISTORY : "registra"

    USERS {
        uuid id PK
        varchar email UK "en minusculas"
        varchar password_hash "argon2/bcrypt"
        varchar full_name
        varchar role "USER | TECHNICIAN | ADMIN"
        boolean is_active
        int failed_login_attempts
        timestamptz locked_until "nullable"
        timestamptz created_at
        timestamptz updated_at
    }
    REFRESH_TOKENS {
        uuid id PK
        uuid user_id FK
        varchar token_hash UK
        timestamptz expires_at
        timestamptz revoked_at "nullable"
        timestamptz created_at
    }
    TICKETS {
        uuid id PK
        varchar title
        text description
        varchar category
        varchar priority
        varchar status
        uuid created_by FK
        uuid assigned_to FK "nullable"
        timestamptz created_at
        timestamptz updated_at
        timestamptz resolved_at "nullable"
        timestamptz deleted_at "nullable, borrado logico"
    }
    TICKET_STATUS_HISTORY {
        uuid id PK
        uuid ticket_id FK
        varchar from_status "nullable al crear"
        varchar to_status
        uuid changed_by FK
        timestamptz changed_at
    }
    COMMENTS {
        uuid id PK
        uuid ticket_id FK
        uuid author_id FK
        text body
        timestamptz created_at
    }
```

## Claves foráneas

- `ON DELETE RESTRICT` en `tickets.created_by`, `tickets.assigned_to`, `comments.*` y `ticket_status_history.*`. Usuarios y tickets nunca se borran físicamente (se desactivan / borrado lógico), así se conserva el historial.
- `ON DELETE CASCADE` solo en `refresh_tokens.user_id`.

## Índices

| Índice | Motivo |
|---|---|
| `users(email)` único | Login |
| `refresh_tokens(token_hash)` único; `refresh_tokens(user_id)` | Validar y revocar tokens |
| `tickets(status)`, `(priority)`, `(category)` | Filtros |
| `tickets(created_by)`, `tickets(assigned_to)` | "Mis tickets" y "mis asignados" |
| `tickets(created_at)` | Orden y paginación (Postgres lo recorre al revés para `DESC`) |
| `ticket_status_history(ticket_id, changed_at)` | Línea de tiempo de un ticket |
| `comments(ticket_id, created_at)` | Comentarios en orden |

La búsqueda de texto parte con `ILIKE`; un índice `pg_trgm` queda como mejora si sobra tiempo.

## Restricciones

- `CHECK` en `role`, `category`, `priority` y `status`.
- `NOT NULL` en los campos obligatorios; `title` limitado a 150 caracteres.
- Que `assigned_to` sea un `TECHNICIAN` se valida en el servicio (no con `CHECK`).
- Las consultas normales filtran siempre `deleted_at IS NULL`.

## Decisión: UUID como clave primaria

Se eligió UUID como única clave (en vez de `bigint` interno + `public_id`): un solo id, no adivinable, simple de explicar. Un UUID **no sustituye** la verificación de propiedad del recurso (protección contra IDOR/BOLA, Fase 3).

## Roles de base de datos (mínimos privilegios)

| Rol | Puede | Lo usa |
|---|---|---|
| `postgres` (superusuario) | Todo | Solo el script de inicialización del contenedor |
| `helpdesk_migrator` | Dueño de la BD y del esquema: crear y alterar tablas | Solo las migraciones |
| `helpdesk_app` | `SELECT`, `INSERT`, `UPDATE`, `DELETE` sobre las tablas. **No** puede crear ni borrar tablas. En `ticket_status_history` solo `SELECT` e `INSERT` | La aplicación en ejecución |

`ticket_status_history` es de solo añadir: la migración `RestrictHistoryWrites` le quita `UPDATE` y `DELETE` a la app.
