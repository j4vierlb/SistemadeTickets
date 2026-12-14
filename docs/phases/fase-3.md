# Fase 3 · Backend seguro

> Estado: **completa** (pendiente de aprobación). 3a: fundamentos y autenticación. 3b: autorización por rol y propiedad, tickets, comentarios, usuarios, métricas, revisión OWASP y guía de estudio. 3c: contraseñas y primer administrador.

## Parte 3a: fundamentos de seguridad y autenticación

### Qué se hizo

| Requisito | Resultado | Dónde |
|---|---|---|
| JWT de acceso de 15 min | HS256 con algoritmo fijado al verificar, `iss` y `aud` validados | `auth/auth.module.ts` |
| Refresh token rotativo en cookie | Aleatorio de 256 bits, solo se guarda su hash SHA-256; cookie `httpOnly`, `SameSite=Strict`, `Secure` en producción, `Path=/api/auth` | `auth/auth.service.ts`, `auth.controller.ts` |
| Reuso = robo | Un refresh ya usado revoca todas las sesiones del usuario; el canje es atómico (gana una sola de dos peticiones concurrentes) | `auth.service.ts` |
| Logout invalida el refresh | Revoca el token y borra la cookie; idempotente | `auth.service.ts` |
| Contraseñas con argon2id | Parámetros por defecto del paquete; política de 10 a 128 caracteres con letra y número | `auth/dto/register.dto.ts` |
| Mismo tiempo para email inexistente | Se verifica contra un hash señuelo para no revelar qué correos existen | `auth.service.ts` |
| Bloqueo de cuenta | 5 intentos fallidos → 15 min; contador actualizado en una sola sentencia SQL atómica | `users/users.service.ts` |
| Validación estricta | `ValidationPipe` con `whitelist` y `forbidNonWhitelisted`: un campo desconocido (por ejemplo `role`) responde 400 | `app.setup.ts` |
| Consultas parametrizadas | Solo ORM y parámetros enlazados; nunca SQL concatenado con datos del usuario | todo el backend |
| Helmet | Cabeceras de seguridad (CSP, HSTS, nosniff, X-Frame-Options...) | `app.setup.ts` |
| CORS con lista blanca | Orígenes explícitos desde `CORS_ORIGINS`; `*` y rutas se rechazan al arrancar | `config/env.validation.ts` |
| Rate limiting | 100/min global por IP; login 5/min; registro 5/hora; refresh 20/min; `/health` exento | `app.module.ts`, `auth.controller.ts` |
| Errores centralizados | Un filtro global: formato único, sin stack traces ni detalles internos | `common/filters/` |
| Logging estructurado | JSON en producción; log de acceso sin query, headers ni body; eventos de auditoría (`LOGIN_FAILED`, `ACCOUNT_LOCKED`, `REFRESH_TOKEN_REUSE`...) sin datos sensibles | `common/middleware/`, `auth.service.ts` |
| `/health` y cierre limpio | `/health` verifica la BD y solo informa up/down; `enableShutdownHooks()` cierra conexiones en SIGTERM | `health/`, `app.setup.ts` |
| Swagger fuera de producción | `/api/docs` en desarrollo; con `NODE_ENV=production` la app **no arranca** si está activo | `config/env.validation.ts` |
| Configuración que se niega a ser insegura | En producción exige cookie `Secure`, rate limit activo, Swagger apagado y secreto JWT de 32+ caracteres | `config/env.validation.ts` |

### Pruebas (84 en total)
- **37 unitarias:** validación de entorno, filtro de errores, guard de roles, servicio de tokens y DTOs.
- **47 de integración (Supertest contra Postgres real):** registro, login, bloqueo y desbloqueo, verificación de tokens (expirado, firma ajena, audiencia incorrecta, `alg: none`, `sub` no UUID, usuario desactivado), rotación y reuso del refresh, concurrencia, logout, cabeceras, CORS, formato de errores, 413, rate limiting y configuración de producción.
- Las pruebas de integración usan la base `helpdesk_test` con **los mismos roles y privilegios** que la real, y se niegan a correr contra una base cuyo nombre no termine en `_test`.
- El CI levanta un Postgres temporal, crea los roles con el mismo script de desarrollo, migra y ejecuta ambas suites.

### Decisiones tomadas

| Decisión | Elegido | Alternativa | Motivo |
|---|---|---|---|
| Autenticación | `@nestjs/jwt` + `argon2` + guards propios | `@nestjs/authentication` (v0.1, scrypt) | Es lo que pide el brief, es estable y cada pieza se puede explicar |
| Rol del usuario | Se lee de la BD en cada petición | Ir dentro del JWT | Desactivar una cuenta o cambiar un rol surte efecto de inmediato, no a los 15 min |
| Bloqueo de cuenta | Respuesta 401 genérica | 429 o 423 | No revela si un correo existe. Costo: un atacante podría bloquear cuentas ajenas por 15 min; se acepta por ser temporal y por el límite por IP |
| Tras el registro | Devuelve el perfil, sin sesión | Login automático | Un solo punto donde se emite sesión |
| Health check | Consulta propia a la BD | `@nestjs/terminus` | Una dependencia menos y no filtra detalles de error |
| Validación de entorno | Al arrancar la app (`load`) | `validate` de ConfigModule | `validate` lee `process.env` al importar el archivo; los tests y el arranque necesitan hacerlo al crear la app |

## Parte 3b: autorización, tickets y métricas

### Qué se hizo

| Requisito | Resultado | Dónde |
|---|---|---|
| Autenticación por defecto | Tres guards globales en orden: rate limit → JWT → roles. Toda ruta exige sesión salvo `@Public()` | `common/guards/`, `app.module.ts`, `auth.module.ts` |
| Usuario leído de la BD en cada petición | Cambiar un rol o desactivar una cuenta surte efecto de inmediato | `jwt-auth.guard.ts` |
| Roles | `@Roles(ADMIN)` en usuarios, asignación y borrado; `@Roles(ADMIN, TECHNICIAN)` en el dashboard | controladores |
| Acceso por propiedad (anti-IDOR) | El filtro "creado por mí o asignado a mí" va **dentro** de la consulta; un ticket ajeno es 404 idéntico a uno inexistente | `tickets.service.ts` (`scopedQuery`), `ticket-access.ts` |
| Flujo de estados | `OPEN → IN_PROGRESS → RESOLVED → CLOSED`, y reabrir `RESOLVED → IN_PROGRESS`. Iniciar exige técnico asignado. `CLOSED` queda congelado | `ticket-workflow.ts` |
| Concurrencia optimista | `UPDATE ... WHERE id AND status = <lo que leí>`; si no afecta 1 fila, 409. Cambio de estado e historial van en una transacción | `changeStatus` |
| Historial | Fila de creación al crear el ticket y una por cada cambio; la BD impide modificarla | `tickets.service.ts`, migración |
| Usuarios (ADMIN) | Crear, listar, ver, editar rol/nombre/activo. Nadie puede cambiar su propio rol ni desactivarse (409). Desactivar revoca sus refresh tokens | `users/` |
| Comentarios | Los ve y crea quien ve el ticket; el autor siempre es el que llama; un ticket cerrado no admite más (409) | `comments/` |
| Dashboard | Total, por estado, por prioridad y horas promedio de resolución, calculado en SQL. ADMIN: global. TECHNICIAN: solo sus asignados | `dashboard/` |
| Listados | Paginación acotada, filtros (`status`, `priority`, `category`, `assignedTo`, `unassigned`), búsqueda `q` con comodines escapados, orden por lista blanca (la prioridad ordena por gravedad, no alfabéticamente) | `list-tickets-query.dto.ts`, `tickets.service.ts` |
| Asignación | Solo ADMIN, solo a técnicos activos; quitar la asignación solo si está `OPEN` | `assign` |
| Borrado de tickets | Borrado lógico, solo ADMIN | `remove` |

### Pruebas (219 en total)
- **44 unitarias:** las 37 de 3a más las reglas puras de flujo de estados (todas las 16 combinaciones) y de acceso.
- **175 de integración** (128 nuevas en 3b), contra Postgres real:
  - `authorization.e2e-spec.ts` (54): matriz 401 sin token en cada ruta, restricciones por rol, IDOR (ajeno = inexistente), visibilidad por rol, escalada del creador, técnicos, asignación masiva (`role`, `createdById`...), ids mal formados, historial inmutable.
  - `tickets.e2e-spec.ts`: flujo completo, ticket cerrado congelado, reglas de asignación, borrado lógico, paginación/filtros/búsqueda/inyección/orden, comentarios y la prueba de lectura obsoleta.
  - `users-dashboard.e2e-spec.ts`: administración de usuarios, autoprotección del ADMIN, métricas por rol.
- **Pruebas de mutación manuales:** se rompió a propósito cada defensa clave y se verificó que alguna prueba fallara (tabla en `docs/security.md`). Detectó que la prueba de concurrencia no protegía nada; se corrigió.

### Decisiones tomadas

| Decisión | Elegido | Alternativa | Motivo |
|---|---|---|---|
| Ticket ajeno | 404 | 403 | No confirma que el id exista |
| Propiedad | En la consulta SQL | Cargar y comparar en código | Un olvido no filtra datos; el ticket ajeno nunca sale de la BD |
| Rol insuficiente | 403 | 404 | La ruta existe y es pública en la documentación; no hay nada que ocultar |
| Estado inválido | 409 | 400 | La petición es válida, el recurso está en otro estado |
| Concurrencia | `UPDATE` condicional | Bloqueo de fila (`FOR UPDATE`) o columna de versión | Sin bloqueos; suficiente para este volumen |
| Creador del ticket | Solo edita título/descripción en `OPEN` y solo puede cerrar | Control total sobre su ticket | Evita que el solicitante se salte al soporte (cambie prioridad o estado) |
| TECHNICIAN en el listado | Ve asignados **y** creados por él | Solo asignados | Un técnico también puede abrir tickets como cualquiera |
| Dashboard del técnico | Solo asignados | También creados | La métrica mide su carga de trabajo |
| Usuarios | Sin `DELETE`; se desactivan | Borrado físico | Conserva la autoría de tickets, comentarios e historial |

### Deuda técnica conocida (además de la de 3a)
- Si a un técnico se le cambia el rol o se desactiva, sus tickets siguen asignados a él hasta que un ADMIN los reasigne.
- Los comentarios se limitan a 500 por ticket en lugar de paginarse.

### Deuda técnica conocida
- Los refresh tokens vencidos o revocados no se borran de la tabla. Se limpiará con una tarea programada (mejora futura).
- Dos pestañas del navegador que renueven el token a la vez pueden provocar un falso positivo de "reuso". El frontend (Fase 4) debe serializar la renovación.
- Los logs de errores 500 incluyen el stack trace en el servidor (necesario para depurar); la redacción solo enmascara claves conocidas, no texto libre.

## Parte 3c: contraseñas y primer administrador

| Requisito | Resultado | Dónde |
|---|---|---|
| Primer ADMIN | Comando de servidor `db:create-admin`; no hay endpoint. No modifica cuentas existentes | `database/create-admin.ts`, `users/create-admin.ts` |
| Cambiar mi contraseña | `PUT /auth/password`: exige la actual, cierra las demás sesiones | `auth/auth.service.ts` |
| Restablecer la de otro | `PUT /users/:id/password`, solo ADMIN; cierra sus sesiones y levanta el bloqueo | `users/users.service.ts` |

Pruebas tras esta parte: 44 unitarias y 186 de integración.
