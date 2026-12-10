# API REST

Todas las rutas llevan el prefijo `/api` (el que Nginx redirige al backend). Sin versionado en el MVP.

Errores comunes a todos los endpoints protegidos: `401` (sin sesión válida), `403` (rol no permitido), `429` (rate limit), `500` (error interno, sin detalles).

Recursos ajenos a los que el usuario no tiene acceso responden `404` (no `403`), para no revelar que existen.

## Auth

| Método | Ruta | Quién | Éxito | Errores |
|---|---|---|---|---|
| POST | `/auth/register` | Público | 201 | 400, 409 (email ya existe) |
| POST | `/auth/login` | Público | 200 (access token en body, refresh en cookie httpOnly) | 400, 401 (mensaje genérico), 429 |
| POST | `/auth/refresh` | Cookie de refresh | 200 (rota el refresh) | 401 |
| POST | `/auth/logout` | Autenticado | 204 (revoca el refresh) | 401 |
| GET | `/auth/me` | Autenticado | 200 | 401 |

Registro público (decidido): cualquier persona puede crear su cuenta. El rol es siempre `USER`, lo fija el servidor (el body no lo acepta) y la ruta lleva rate limit estricto.

## Users

| Método | Ruta | Quién | Éxito | Errores |
|---|---|---|---|---|
| GET | `/users` (`?role=`, paginado) | ADMIN | 200 | 403 |
| POST | `/users` | ADMIN | 201 | 400, 409 |
| GET | `/users/:id` | ADMIN | 200 | 404 |
| PATCH | `/users/:id` (nombre, rol, `is_active`) | ADMIN | 200 | 400, 404 |

No hay `DELETE`: los usuarios se desactivan con `PATCH`.

## Tickets

| Método | Ruta | Quién | Éxito | Errores |
|---|---|---|---|---|
| POST | `/tickets` | Cualquier autenticado | 201 | 400 |
| GET | `/tickets` | Autenticado, filtrado por rol | 200 | 400 |
| GET | `/tickets/:id` | Creador, técnico asignado o ADMIN | 200 | 404 |
| PATCH | `/tickets/:id` (título, descripción, categoría, prioridad) | Creador (solo título y descripción, solo en OPEN), técnico asignado o ADMIN | 200 | 400, 404, 409 |
| PATCH | `/tickets/:id/status` | Técnico asignado o ADMIN; el creador solo RESOLVED→CLOSED | 200 (crea fila de historial) | 400, 404, 409 |
| PATCH | `/tickets/:id/assignee` | ADMIN | 200 | 400 (no es técnico), 404 |
| DELETE | `/tickets/:id` | ADMIN | 204 (borrado lógico) | 404 |
| GET | `/tickets/:id/history` | Igual que el ticket | 200 | 404 |

`GET /tickets` según rol: USER ve los que creó, TECHNICIAN los asignados a él, ADMIN todos.
Query params: `page`, `limit` (con máximo), `q`, `status`, `priority`, `category`, `assignedTo`, `sort`.

Transiciones de estado válidas: `OPEN → IN_PROGRESS → RESOLVED → CLOSED`, y reabrir `RESOLVED → IN_PROGRESS`. Cualquier otra responde `409`.

## Comments

| Método | Ruta | Quién | Éxito | Errores |
|---|---|---|---|---|
| GET | `/tickets/:id/comments` | Quien tenga acceso al ticket | 200 | 404 |
| POST | `/tickets/:id/comments` | Quien tenga acceso al ticket | 201 | 400, 404 |

## Dashboard y salud

| Método | Ruta | Quién | Éxito | Errores |
|---|---|---|---|---|
| GET | `/dashboard/metrics` (por estado, por prioridad, tiempo promedio de resolución) | ADMIN (global), TECHNICIAN (sus tickets) | 200 | 403 para USER |
| GET | `/health` | Público | 200 | 503 |
