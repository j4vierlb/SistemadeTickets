# Seguridad: revisión OWASP

Revisión del backend contra el **OWASP Top 10 (2021)** y el **OWASP API Security Top 10 (2023)**. Cada fila dice qué riesgo hay, qué se hizo, dónde está y qué prueba lo demuestra. Lo que queda abierto se dice sin adornos al final.

Estado: Fase 3 (backend). Las filas de infraestructura (TLS, firewall, escaneo de imágenes) se completan en las fases 5 y 6.

## OWASP Top 10 (2021)

| # | Riesgo | Medida | Dónde | Prueba |
|---|---|---|---|---|
| A01 | Control de acceso roto | Guards globales (JWT → roles); acceso por propiedad dentro de la consulta SQL; ParseUUIDPipe; ids ajenos = 404 | `common/guards/`, `tickets/tickets.service.ts` (`scopedQuery`), `ticket-access.ts` | `authorization.e2e-spec.ts` (54 casos) |
| A02 | Fallos criptográficos | argon2id para contraseñas; refresh token aleatorio de 256 bits guardado como hash SHA-256; JWT HS256 con secreto ≥ 32 caracteres; cookie `Secure` en producción | `users/users.service.ts`, `auth/auth.service.ts`, `config/env.validation.ts` | `auth.e2e-spec.ts`, `env.validation.spec.ts` |
| A03 | Inyección | Solo consultas parametrizadas; `ORDER BY` por lista blanca; `LIKE` con comodines escapados; `ValidationPipe` con `whitelist` | `tickets.service.ts`, `common/like.ts`, `app.setup.ts` | `tickets.e2e-spec.ts` (inyección en búsqueda y orden) |
| A04 | Diseño inseguro | Modelo de amenazas simple desde la Fase 1; máquina de estados explícita; roles mínimos en BD; regla de negocio en el servidor, nunca en el cliente | `docs/architecture.md`, `ticket-workflow.ts` | `ticket-workflow.spec.ts`, `tickets.e2e-spec.ts` |
| A05 | Configuración incorrecta | Helmet; CORS con lista blanca; Swagger apagado en producción; la app **no arranca** con configuración insegura en producción; errores genéricos | `app.setup.ts`, `config/env.validation.ts`, `common/filters/` | `security.e2e-spec.ts` |
| A06 | Componentes vulnerables | `npm audit` y Trivy en CI (Fase 6); Dependabot | Fase 6 | pendiente |
| A07 | Fallos de identificación y autenticación | Bloqueo tras 5 intentos; respuesta idéntica para correo inexistente (y mismo tiempo); rotación de refresh con detección de reuso; límite de peticiones en login; cambiar la contraseña exige la actual, cuenta para el bloqueo y cierra las demás sesiones | `auth/`, `users.service.ts` | `auth.e2e-spec.ts`, `throttling.e2e-spec.ts`, `passwords.e2e-spec.ts` |
| A08 | Fallos de integridad de software y datos | `package-lock.json` con instalación `npm ci`; historial de estados de solo inserción (la BD lo impide); firma y verificación de imágenes en Fase 6 | migración `RestrictHistoryWrites` | `tickets.e2e-spec.ts` (historial inmutable) |
| A09 | Fallos de registro y monitoreo | Logs JSON con redacción; eventos de auditoría (`LOGIN_FAILED`, `ACCOUNT_LOCKED`, `REFRESH_TOKEN_REUSE`, `ACCESS_DENIED`, `TICKET_ASSIGNED`, `USER_UPDATED`...) sin datos sensibles | `common/middleware/`, servicios | revisión manual |
| A10 | SSRF | El backend no hace peticiones salientes a URLs del usuario | — | no aplica |

## OWASP API Security Top 10 (2023)

| # | Riesgo | Medida | Prueba |
|---|---|---|---|
| API1 | Autorización rota a nivel de objeto (BOLA/IDOR) | El filtro de propiedad es parte de la consulta: un ticket ajeno no se carga y responde **404 igual que uno inexistente** | `authorization.e2e-spec.ts` compara cuerpo y estado con un id inexistente |
| API2 | Autenticación rota | Ver A07; JWT con algoritmo, `iss` y `aud` fijados (rechaza `alg: none`, firma ajena, audiencia incorrecta, expirado) | `auth.e2e-spec.ts` |
| API3 | Autorización rota a nivel de propiedad | Los DTOs no aceptan `role`, `createdById`, `status` ni `authorId` donde no corresponde (400 por campo no permitido); las respuestas solo incluyen id y nombre de las personas, nunca correo ni hash | `authorization.e2e-spec.ts` (asignación masiva) |
| API4 | Consumo de recursos sin límite | Rate limit global y por ruta; `limit` máximo 100, `page` máximo 10000; cuerpo máximo de 100 kb; comentarios por ticket acotados a 500 | `throttling.e2e-spec.ts`, `tickets.e2e-spec.ts` |
| API5 | Autorización rota a nivel de función | `@Roles()` en las rutas de administración; **denegar por defecto**: toda ruta exige sesión salvo `@Public()` | `authorization.e2e-spec.ts` (matriz 401/403 por ruta) |
| API6 | Acceso sin restricción a flujos de negocio sensibles | Registro con límite de 5 por hora; transiciones de estado validadas; solo ADMIN asigna; creador solo puede cerrar | `tickets.e2e-spec.ts` |
| API7 | SSRF | No aplica (sin peticiones salientes) | — |
| API8 | Configuración de seguridad incorrecta | Ver A05 | `security.e2e-spec.ts` |
| API9 | Gestión inadecuada del inventario | Un único prefijo `/api`, documentado en `docs/api.md`; Swagger solo en desarrollo; sin versiones antiguas | revisión manual |
| API10 | Consumo inseguro de APIs | No consume APIs de terceros | — |

## Cómo sabemos que las pruebas protegen de verdad

Un test que pasa no demuestra que proteja. Se aplicaron **mutaciones manuales**: se rompió a propósito cada defensa y se comprobó que la suite fallaba.

| Mutación | Resultado |
|---|---|
| Quitar el filtro de propiedad de `scopedQuery` (IDOR) | 17 pruebas fallan |
| `canManage` devuelve siempre `true` | 6 fallan |
| Quitar `@Roles(ADMIN)` de `/users` | 2 fallan |
| Desactivar `forbidNonWhitelisted` | 6 fallan |
| Permitir asignar a quien no es técnico | 2 fallan |
| El guard JWT no comprueba que el usuario esté activo | 111 fallan |
| Quitar `status: from` del `UPDATE` condicional (carrera) | **al principio 0 fallaban**; se añadió una prueba de lectura obsoleta y ahora falla |

La última fila es la lección: la prueba "dos cambios simultáneos" parecía cubrir la concurrencia, pero la segunda petición fallaba antes por la validación de transición, sin llegar a ejecutar el `UPDATE` condicional. La prueba nueva simula una lectura obsoleta de forma determinista.

Mutaciones sobre la gestión de contraseñas:

| Mutación | Resultado |
|---|---|
| No cerrar las sesiones al cambiar la contraseña | 2 fallan |
| Permitir que un ADMIN restablezca la suya sin la actual | 1 falla |
| Ignorar el bloqueo al cambiar la contraseña | 1 falla |

## Riesgos conocidos y aceptados

| Riesgo | Por qué se acepta / cuándo se resuelve |
|---|---|
| Un atacante puede bloquear 15 min la cuenta de otra persona fallando su contraseña | Es temporal, hay límite por IP y evita fuerza bruta. Alternativa (CAPTCHA, bloqueo por IP+cuenta) fuera del alcance del MVP |
| Tras cambiar o restablecer una contraseña, un access token ya emitido sigue valiendo hasta 15 min | Los refresh tokens se revocan al instante. Para cortar también el acceso vigente, el ADMIN puede desactivar la cuenta |
| No hay recuperación de contraseña por correo | Requiere un servicio de email, fuera del MVP. Un ADMIN la restablece |
| Los refresh tokens vencidos no se purgan | Tarea programada futura; no afecta la seguridad, solo el tamaño de la tabla |
| Dos pestañas que renuevan el token a la vez pueden disparar el falso positivo de reuso | El frontend (Fase 4) serializa la renovación |
| Cambiar el rol de un técnico a otro rol, o desactivarlo, deja sus tickets asignados | Un ADMIN puede reasignarlos; `canManage` ya no le da poder si dejó de ser técnico. Mejora futura: aviso o reasignación automática |
| Contadores de rate limit en memoria del proceso | Válido con una sola instancia (el despliegue previsto). Con varias habría que usar Redis |
| Secreto JWT simétrico (HS256) | Un solo servicio firma y verifica; no hay terceros que verifiquen. Rotación manual cambiando la variable |
