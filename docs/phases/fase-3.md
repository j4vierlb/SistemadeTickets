# Fase 3 · Backend seguro

> Estado: **en curso**. Parte 3a (fundamentos y autenticación) lista. La parte 3b (autorización por rol, tickets, comentarios, métricas, tabla OWASP y guía de estudio) se documenta al cerrar la fase.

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

### Pendiente en la parte 3b
- Usuarios (ADMIN), tickets, comentarios y dashboard con control de acceso por rol y por propiedad (IDOR/BOLA).
- Pruebas de autorización negativas.
- Tabla de revisión OWASP Top 10 y API Security Top 10.
- Guía de estudio de la fase.

### Deuda técnica conocida
- Los refresh tokens vencidos o revocados no se borran de la tabla. Se limpiará con una tarea programada (mejora futura).
- Dos pestañas del navegador que renueven el token a la vez pueden provocar un falso positivo de "reuso". El frontend (Fase 4) debe serializar la renovación.
- Los logs de errores 500 incluyen el stack trace en el servidor (necesario para depurar); la redacción solo enmascara claves conocidas, no texto libre.
