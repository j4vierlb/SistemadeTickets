# API REST

Todas las rutas llevan el prefijo `/api` (el que Nginx redirige al backend). Sin versionado en el MVP.

Errores comunes a todos los endpoints protegidos: `401` (sin sesión válida), `403` (rol no permitido), `429` (rate limit), `500` (error interno, sin detalles).

Formato único de error (lo produce un filtro global): `{ "statusCode": 400, "error": "BAD_REQUEST", "message": "..." | ["..."] }`. En producción un `500` siempre responde un mensaje genérico; el detalle solo queda en el log del servidor.

Autenticación: `Authorization: Bearer <accessToken>` (JWT, 15 min). El refresh token viaja **solo** en la cookie `refresh_token` (httpOnly, SameSite=Strict, Secure en producción, `Path=/api/auth`) y nunca en el cuerpo de la respuesta.

Rutas fuera del prefijo `/api`: `GET /health`.

Recursos ajenos a los que el usuario no tiene acceso responden `404` (no `403`), para no revelar que existen.

## Auth

| Método | Ruta | Quién | Éxito | Errores |
|---|---|---|---|---|
| POST | `/auth/register` | Público (5 por hora y por IP) | 201 (perfil, sin hash) | 400, 409 (email ya existe), 429 |
| POST | `/auth/login` | Público (5 por minuto y por IP) | 200 (access token en body, refresh en cookie httpOnly) | 400, 401 (mensaje genérico, también si la cuenta está bloqueada), 429 |
| POST | `/auth/refresh` | Cookie de refresh (20 por minuto) | 200 (rota el refresh: el anterior queda inutilizable) | 401, 429 |
| POST | `/auth/logout` | Cookie de refresh, sin access token | 204 (revoca el refresh; idempotente) | — |
| GET | `/auth/me` | Autenticado | 200 | 401 |
| PUT | `/auth/password` (`{ currentPassword, newPassword }`, 5 por minuto) | Autenticado | 200 (igual que login: sesión nueva) | 400, 401, 429 |

Registro público (decidido): cualquier persona puede crear su cuenta. El rol es siempre `USER`, lo fija el servidor (enviar `role` en el body responde `400`) y la ruta lleva rate limit estricto.

Cambiar la contraseña cierra todas las sesiones y devuelve una nueva a quien la cambió. Una contraseña actual incorrecta responde `400` (no `401`, para que el cliente no intente renovar el token) y cuenta para el bloqueo de la cuenta. La nueva debe ser distinta de la actual. Los access tokens ya emitidos siguen valiendo hasta expirar (15 min como máximo).

Política de contraseña: de 10 a 128 caracteres, con al menos una letra y un número. Tras 5 intentos fallidos la cuenta se bloquea 15 minutos. Reusar un refresh token ya utilizado se trata como robo y revoca todas las sesiones de ese usuario.

## Users

| Método | Ruta | Quién | Éxito | Errores |
|---|---|---|---|---|
| GET | `/users` (`?role=`, `?q=`, paginado) | ADMIN | 200 | 403 |
| POST | `/users` | ADMIN | 201 | 400, 409 |
| GET | `/users/:id` | ADMIN | 200 | 404 |
| PATCH | `/users/:id` (nombre, rol, `isActive`) | ADMIN | 200 | 400, 404, 409 |
| PUT | `/users/:id/password` (`{ password }`) | ADMIN | 204 | 400, 404, 409 (la propia cuenta) |

Restablecer la contraseña de otra persona cierra sus sesiones y levanta el bloqueo. El ADMIN cambia la suya en `/auth/password`, que exige la actual.

El primer ADMIN no se crea por la API, sino con un comando en el servidor (ver el [README](../README.md#primer-administrador)).

No hay `DELETE`: los usuarios se desactivan con `PATCH`. Un ADMIN no puede cambiar su propio rol ni desactivarse (`409`), para no dejar el sistema sin administradores. Desactivar a alguien revoca sus sesiones. La respuesta nunca incluye el hash de la contraseña.

## Tickets

| Método | Ruta | Quién | Éxito | Errores |
|---|---|---|---|---|
| POST | `/tickets` | Cualquier autenticado | 201 | 400 |
| GET | `/tickets` | Autenticado, filtrado por rol | 200 | 400 |
| GET | `/tickets/:id` | Creador, técnico asignado o ADMIN | 200 | 404 |
| PATCH | `/tickets/:id` (título, descripción, categoría, prioridad) | Creador (solo título y descripción, solo en OPEN), técnico asignado o ADMIN | 200 | 400, 404, 409 |
| PATCH | `/tickets/:id/status` | Técnico asignado o ADMIN; el creador solo RESOLVED→CLOSED | 200 (crea fila de historial) | 400, 404, 409 |
| PATCH | `/tickets/:id/assignee` (`{ assignedToId: uuid \| null }`) | ADMIN | 200 | 400 (no es técnico activo), 404, 409 |
| DELETE | `/tickets/:id` | ADMIN | 204 (borrado lógico) | 404 |
| GET | `/tickets/:id/history` | Igual que el ticket | 200 | 404 |

`GET /tickets` según rol: USER y TECHNICIAN ven los que crearon **o** les están asignados; ADMIN todos. Un ticket al que no se tiene acceso responde `404`, igual que uno inexistente. Un id mal formado responde `400`.

Query params: `page` (por defecto 1, máx. 10000), `limit` (por defecto 20, máx. 100), `q` (busca en título y descripción), `status`, `priority`, `category`, `assignedTo` (uuid), `unassigned=true`, `sort` (`createdAt`, `-createdAt`, `updatedAt`, `-updatedAt`, `priority`, `-priority`; por defecto `-createdAt`). Parámetros desconocidos responden `400`.

Respuesta de lista: `{ "items": [...], "total": 42, "page": 1, "limit": 20 }`. Cada ticket incluye `createdBy` y `assignedTo` solo con `id` y `fullName`.

Reglas de edición: el creador solo cambia título y descripción y solo mientras el ticket está `OPEN`; categoría y prioridad las cambian el técnico asignado o un ADMIN (`403` si no). Un ticket `CLOSED` no se modifica (`409`). Si el ticket cambió entre la lectura y la escritura, responde `409` y se reintenta.

Transiciones de estado válidas: `OPEN → IN_PROGRESS → RESOLVED → CLOSED`, y reabrir `RESOLVED → IN_PROGRESS`. Cualquier otra responde `409`. Pasar a `IN_PROGRESS` exige que el ticket tenga técnico asignado. Quitar la asignación solo es posible con el ticket `OPEN`.

## Comments

| Método | Ruta | Quién | Éxito | Errores |
|---|---|---|---|---|
| GET | `/tickets/:id/comments` | Quien tenga acceso al ticket | 200 | 404 |
| POST | `/tickets/:id/comments` (`{ body }`, 1–2000 caracteres) | Quien tenga acceso al ticket | 201 (el autor es siempre quien llama) | 400, 404, 409 (ticket cerrado) |

## Dashboard y salud

| Método | Ruta | Quién | Éxito | Errores |
|---|---|---|---|---|
| GET | `/dashboard/metrics` → `{ total, byStatus, byPriority, averageResolutionHours }` | ADMIN (global), TECHNICIAN (sus tickets) | 200 | 403 para USER |
| GET | `/health` (fuera de `/api`, sin rate limit) | Público | 200 `{"status":"ok"}` | 503 (BD caída, sin detalles) |
