# Guía de estudio · Fase 3: Backend seguro

Intenta responder las preguntas del final sin mirar y después compara. Los archivos que se citan están en `backend/src/`.

## 1. Conceptos clave

**Autenticación vs autorización.** Autenticar es saber *quién* eres (login, token). Autorizar es decidir *qué puedes hacer* (roles, propiedad). Se responden con códigos distintos: sin sesión válida → `401`; con sesión pero sin permiso → `403`.

**Hash de contraseñas: argon2id.** Un hash no se puede revertir y es deliberadamente lento y costoso en memoria, lo que encarece la fuerza bruta. Nunca se guarda la contraseña ni se registra en logs. bcrypt también es válido; argon2id es la recomendación actual de OWASP.

**JWT de acceso (15 min).** Token firmado (HS256) con `sub` (id del usuario), `iss` y `aud`. Al verificar se **fija** el algoritmo, el emisor y la audiencia: así no sirve `alg: none` ni un token de otro sistema. Vive poco porque no se puede revocar.

**Refresh token opaco y rotativo.** Cadena aleatoria de 256 bits en una cookie `httpOnly` (JavaScript no la lee: un XSS no la roba), `SameSite=Strict` (no viaja en peticiones de otros sitios: defensa contra CSRF), `Secure` en producción y `Path=/api/auth` (solo se envía a esas rutas). En la BD solo se guarda su **hash SHA-256**: si se filtra la base, los tokens no sirven. Cada uso lo cambia por uno nuevo (rotación).

**Detección de reuso.** Si llega un refresh que ya se usó, alguien lo copió. Se revocan *todas* las sesiones del usuario y debe iniciar sesión otra vez.

**Canje atómico.** Dos peticiones simultáneas con el mismo refresh: gana una sola, porque el canje es un `UPDATE ... WHERE revoked_at IS NULL` y se mira cuántas filas afectó.

**Igualar tiempos.** Si el correo no existe, igual se calcula un hash contra uno señuelo. Así el tiempo de respuesta no revela qué correos están registrados. Lo mismo con el mensaje: siempre "credenciales inválidas".

**Bloqueo de cuenta.** 5 fallos → 15 min. El contador se incrementa con una sola sentencia SQL (si se hiciera "leer, sumar, escribir", dos intentos simultáneos contarían uno).

**Guards globales y orden.** Un *guard* decide si la petición continúa. Aquí hay tres, en este orden: `ThrottlerGuard` (límite de peticiones, antes de gastar recursos), `JwtAuthGuard` (¿hay sesión?) y `RolesGuard` (¿el rol alcanza?). Son **globales y por defecto cerrados**: una ruta nueva exige sesión sin que nadie lo recuerde; para abrirla hay que escribir `@Public()` a propósito. Es la diferencia entre "olvidé protegerla" y "olvidé abrirla".

**Usuario cargado de la BD en cada petición.** El JWT solo identifica (`sub`). El rol y si está activo se leen de la BD en cada petición, así desactivar o degradar a alguien surte efecto ya, no a los 15 minutos. Costo: una consulta por petición (aceptable aquí; con mucha carga se cachearía unos segundos).

**IDOR / BOLA (acceso por id).** Cambiar el `:id` de la URL para ver el ticket de otro es el fallo más común en APIs. Defensa: la condición de propiedad va **en la consulta** (`WHERE id = ? AND (created_by = yo OR assigned_to = yo)`). El ticket ajeno nunca se carga y se responde `404`, igual que si no existiera, para no confirmar que existe.

**Mass assignment (asignación masiva).** Si el servidor copia el body entero a la entidad, el cliente puede mandar `role: "ADMIN"`. Defensa: DTOs con lista blanca de campos (`whitelist` + `forbidNonWhitelisted`) → cualquier campo extra es `400`; y los datos sensibles (`createdById`, `authorId`) los pone el servidor.

**Validación con DTOs y `ValidationPipe`.** `class-validator` declara reglas por campo; `transform` convierte tipos (`"2"` → `2`); `@Transform(trim)` limpia espacios. `ParseUUIDPipe` convierte un id mal formado en `400` en vez de un error de Postgres.

**Máquina de estados.** Las transiciones permitidas están en una tabla (`TRANSITIONS`), no repartidas en `if`. Es fácil de revisar, de probar (16 combinaciones) y de explicar.

**Concurrencia optimista.** Se lee el ticket, se decide, y se escribe con `UPDATE ... WHERE id = ? AND status = <lo leído>`. Si otra petición cambió el estado antes, el `UPDATE` afecta 0 filas y se responde `409`. No hay bloqueos. Se evita así "leer y luego `save()`", que pisaría el cambio ajeno.

**Transacción.** Cambiar el estado y escribir el historial van juntos: o ocurren ambos o ninguno. Si el historial falla, el estado vuelve atrás.

**Historial de solo inserción.** La base ni siquiera permite `UPDATE`/`DELETE` sobre `ticket_status_history` al rol de la app (Fase 2). La autoría de lo que pasó no se puede reescribir ni por un bug.

**Códigos HTTP elegidos.** `400` entrada mal formada · `401` sin sesión · `403` sesión sin permiso · `404` no existe *o no puedes verlo* · `409` conflicto con el estado actual (transición inválida, ticket cerrado, correo duplicado, cambio simultáneo) · `429` demasiadas peticiones.

**Rate limiting.** Máximo de peticiones por IP y ventana. Más estricto en login (fuerza bruta) y registro (spam). Detrás de Nginx hay que confiar en `X-Forwarded-For` (`TRUST_PROXY`), si no todos parecen venir de la IP del proxy.

**Inyección SQL.** Se evita con parámetros enlazados (`:q`), nunca concatenando. Dos casos que parametrizar no resuelve: el `ORDER BY` (los nombres de columna no son parámetros → lista blanca) y el `LIKE` (el usuario puede meter `%` y `_`; se escapan para que sean texto literal).

**Errores sin filtrar información.** Un filtro global convierte cualquier excepción en `{ statusCode, error, message }`. Un `500` siempre dice "Error interno"; el detalle va solo al log.

**Configuración que se niega a ser insegura.** En producción la app no arranca si Swagger está activo, la cookie no es `Secure`, el rate limit está apagado o el secreto JWT es corto. Es más barato fallar al arrancar que descubrirlo en un incidente.

**Logs de auditoría.** Eventos con nombre (`LOGIN_FAILED`, `ACCESS_DENIED`...) con ids, no con contraseñas ni tokens. Permiten reconstruir qué pasó.

**Pruebas de integración con Postgres real.** Prueban la app completa (rutas, guards, SQL, restricciones) con Supertest. Usan la base `helpdesk_test` con los mismos roles y permisos que la real, y se niegan a ejecutarse contra una base cuyo nombre no termine en `_test`.

**Pruebas de mutación manuales.** Un test verde no prueba que proteja. Se rompe a propósito una defensa (por ejemplo, quitar el filtro de propiedad) y se comprueba que algún test falle. Si no falla, el test es decorativo. Aquí encontró uno: la prueba de concurrencia no protegía nada.

## 2. El código, paso a paso

### 2.1 Cómo se decide si una petición pasa (`common/guards/`)

```ts
const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [handler, class]);
if (isPublic) return true;
```
`@Public()` guarda un marcador en la ruta. El guard lo lee con `Reflector`; si está, deja pasar. Todo lo demás exige token.

```ts
({ sub: subject } = await this.jwt.verifyAsync(token));
...
if (typeof subject !== 'string' || !isUUID(subject)) throw new UnauthorizedException(MESSAGE);
const user = await this.users.findActiveById(subject);
if (!user) throw new UnauthorizedException(MESSAGE);
request.user = { id, email, fullName, role };
```
1. Verifica firma, expiración, emisor y audiencia (si falla, `401` con mensaje genérico).
2. Comprueba que `sub` sea un UUID (nunca se confía en el contenido del token).
3. Carga al usuario **activo** de la BD: si lo desactivaron, `401` aunque el token siga vigente.
4. Deja `request.user` para los controladores (`@CurrentUser()`).

```ts
const required = this.reflector.getAllAndOverride<Role[]>(ROLES_KEY, [handler, class]);
if (!required || required.length === 0) return true;
if (!user || !required.includes(user.role)) throw new ForbiddenException(...);
```
`RolesGuard`: si la ruta no declara `@Roles`, no restringe por rol (ya exigió sesión el guard anterior). Si lo declara y el rol no está, `403`.

### 2.2 Acceso por propiedad (`tickets.service.ts`)

```ts
private scopedQuery(user: AuthUser) {
  const qb = this.tickets.createQueryBuilder('t')
    .leftJoin('t.createdBy', 'creator').addSelect(['creator.id', 'creator.fullName'])
    ...
  if (user.role !== Role.ADMIN) {
    qb.andWhere('(t.createdById = :scopeUser OR t.assignedToId = :scopeUser)', { scopeUser: user.id });
  }
  return qb;
}
```
Toda lectura (lista, detalle, historial, comentarios) parte de esta consulta. `addSelect` solo trae `id` y `fullName` de las personas: **el correo y el hash no salen de la BD**. Si no eres ADMIN, se añade el filtro de propiedad. Hay un único lugar donde se define quién ve qué.

```ts
async findAccessible(id, user) {
  const ticket = await this.scopedQuery(user).andWhere('t.id = :id', { id }).getOne();
  if (!ticket) throw new NotFoundException('Ticket no encontrado');
  return ticket;
}
```
Ticket ajeno e inexistente producen exactamente la misma respuesta.

### 2.3 Cambio de estado (`changeStatus`)

```ts
const ticket = await this.findAccessible(id, user);
const mayClose = isCreator(user, ticket) && to === TicketStatus.CLOSED;
if (!canManage(user, ticket) && !mayClose) this.deny(...);   // 403
if (!canTransition(from, to)) throw new ConflictException(...); // 409
if (to === IN_PROGRESS && !ticket.assignedToId) throw new ConflictException(...);
```
Orden de las comprobaciones: ¿puedo verlo? (404) → ¿tengo permiso? (403) → ¿la transición es válida? (409) → ¿cumple la regla de negocio? (409).

```ts
await this.dataSource.transaction(async (manager) => {
  const result = await manager.update(Ticket, { id, status: from, deletedAt: IsNull() }, { status: to, ... });
  if (result.affected !== 1) throw this.staleTicket();
  await manager.insert(TicketStatusHistory, { ticketId: id, fromStatus: from, toStatus: to, changedById: user.id });
});
```
- `status: from` en el `WHERE` es la **concurrencia optimista**: solo actualiza si nadie lo cambió desde que lo leí.
- `affected !== 1` → alguien se adelantó → `409`, y la transacción se deshace (no queda historial).
- Al pasar a `RESOLVED` se guarda `resolvedAt`; al reabrir se limpia. De ahí sale la métrica de tiempo de resolución.

### 2.4 Reglas puras (`ticket-access.ts`, `ticket-workflow.ts`)
Son funciones sin base de datos: `canManage`, `canView`, `canTransition`. Por eso tienen pruebas unitarias exhaustivas y son fáciles de explicar en una entrevista. Nótese que `canManage` exige que el usuario **siga siendo** técnico: una asignación vieja no otorga poder si cambió de rol.

### 2.5 Orden y búsqueda seguros

```ts
const PRIORITY_RANK = `CASE t.priority WHEN 'CRITICAL' THEN 4 ... END`;
```
Ordenar `priority` alfabéticamente daría `CRITICAL, HIGH, LOW, MEDIUM`. El `CASE` lo ordena por gravedad. El valor de `sort` nunca llega al SQL: se compara contra una lista blanca y se traduce a columnas fijas.

```ts
qb.andWhere('(t.title ILIKE :q OR t.description ILIKE :q)', { q: containsPattern(query.q) });
```
`containsPattern` escapa `\`, `%` y `_`, así buscar `100%` encuentra el texto literal y no "todo".

```ts
qb.addOrderBy('t.id', 'ASC'); // orden determinista
```
Sin un desempate único, dos tickets con la misma fecha pueden aparecer en dos páginas o en ninguna.

### 2.6 Usuarios y autoprotección (`users.service.ts`)
- `createUser` hace el hash y mapea el error `23505` (violación de unicidad) a `409`: no se consulta "¿existe el correo?" antes, porque dos peticiones simultáneas pasarían ambas la comprobación. Se inserta y se captura el error.
- `update`: un ADMIN no puede cambiar su propio rol ni desactivarse (`409`). Desactivar a otro **revoca sus refresh tokens**.
- `registerFailedLogin` es una sola sentencia SQL atómica que suma el fallo y fija el bloqueo si llega a 5.

### 2.7 Dashboard
Cuenta por estado y prioridad con `GROUP BY` en SQL (no trae miles de filas a memoria) y calcula `AVG(resolved_at - created_at)` en horas. `zeroed()` garantiza que todos los estados aparezcan aunque valgan 0, lo que facilita el gráfico del frontend. En SQL crudo hay que filtrar `deleted_at IS NULL` a mano.

### 2.8 La prueba que no probaba nada
La prueba "dos cambios simultáneos" no fallaba al quitar `status: from`: la segunda petición ya era rechazada antes, en la validación de transición (porque la primera ya había terminado), y nunca llegaba al `UPDATE`. La prueba nueva carga el ticket, lo cambia por debajo, y luego intenta actuar con la lectura vieja: es determinista y falla si se quita la condición.

## 3. Comandos útiles

```bash
cd backend
npm run build              # compila (estricto)
npm run lint               # oxlint con reglas de tipos
npm run test:ci            # pruebas unitarias
npm run db:test:setup      # crea/migra la base helpdesk_test
npm run test:e2e           # pruebas de integración (necesitan Postgres)
npm run test:e2e -- test/tickets.e2e-spec.ts   # un solo archivo
```

Probar a mano (con el servidor en `npm run start:dev` y datos de `npm run db:seed`):

```bash
# login: guarda el token y la cookie
curl -s -c cookies.txt -X POST localhost:3000/api/auth/login \
  -H 'Content-Type: application/json' \
  -d '{"email":"admin@helpdesk.local","password":"<SEED_PASSWORD>"}'
# con el access token:
curl -s localhost:3000/api/tickets -H "Authorization: Bearer $TOKEN"
```

## 4. Preguntas de repaso

1. ¿Qué diferencia hay entre `401` y `403`? ¿Cuándo respondes `404` en lugar de `403`?
2. ¿Por qué el refresh token va en una cookie `httpOnly` y el access token no se guarda en cookie?
3. ¿Por qué se guarda el hash SHA-256 del refresh token y no el token?
4. ¿Qué pasa si alguien reutiliza un refresh token ya usado? ¿Por qué?
5. ¿Por qué el login responde igual si el correo no existe y se calcula un hash de todos modos?
6. ¿Qué es un IDOR y cómo lo evita este proyecto? ¿Por qué filtrar en la consulta y no después?
7. ¿Qué es la asignación masiva y qué dos mecanismos la bloquean?
8. ¿Por qué el rol se lee de la BD en cada petición y no del JWT? ¿Qué cuesta?
9. ¿Qué significa que los guards sean "globales y cerrados por defecto"?
10. Explica la concurrencia optimista usada en `changeStatus`. ¿Qué pasa con el historial si falla?
11. ¿Por qué el estado inválido responde `409` y no `400`?
12. ¿Por qué `ORDER BY` y `LIKE` necesitan tratamiento especial aunque uses parámetros?
13. ¿Por qué no existe `DELETE /users`?
14. ¿Qué es una prueba de mutación y qué encontró en este proyecto?
15. ¿Qué riesgos de seguridad conocidos quedan y por qué los aceptaste?
16. ¿Por qué la app se niega a arrancar en producción con Swagger activo?
17. Un técnico cambia de rol a USER pero tiene tickets asignados. ¿Qué puede hacer sobre ellos? ¿Por qué?
18. ¿Por qué el listado ordena también por `id`?

## 5. Respuestas modelo

1. `401`: no hay sesión válida (no sé quién eres). `403`: sé quién eres pero tu rol no permite la acción. `404` cuando la existencia del recurso es en sí información que no debo dar: un ticket ajeno responde igual que uno inexistente.
2. La cookie `httpOnly` no es legible por JavaScript, así que un XSS no la roba; además `SameSite=Strict` y `Path=/api/auth` limitan cuándo se envía. El access token vive 15 min en memoria del frontend: si estuviera en cookie sería enviado automáticamente (riesgo CSRF) y no hace falta persistirlo.
3. Si se filtra la base de datos (copia, SQL injection de lectura), un hash no permite usar el token. Como el token es aleatorio de 256 bits, un hash rápido (SHA-256) basta; argon2 es para contraseñas, que tienen poca entropía.
4. Se revocan todas las sesiones del usuario. Un token usado solo puede reaparecer si alguien lo copió; no sé quién de los dos es el legítimo, así que se cierran ambos.
5. Para que ni el mensaje ni el tiempo revelen qué correos están registrados (enumeración de usuarios).
6. Cambiar el id en la URL para acceder a datos de otro. Se evita metiendo la condición de propiedad en el `WHERE`. Filtrar después implica cargar el dato ajeno y depender de que cada ruta recuerde comprobar; en la consulta, olvidar la comprobación es imposible porque todas pasan por `scopedQuery`.
7. Que el cliente fije campos que no debe (`role`, `createdById`). Lo bloquean los DTOs con `whitelist`/`forbidNonWhitelisted` (campo extra → `400`) y que el servidor ponga los datos sensibles (autor, creador) en vez de leerlos del body.
8. Para que desactivar una cuenta o cambiar un rol tenga efecto inmediato y no a los 15 minutos. Cuesta una consulta por petición; con mucho tráfico se cachearía unos segundos.
9. Toda ruta exige sesión salvo que se marque `@Public()`, y el rol se comprueba donde se declara `@Roles`. Equivocarse por omisión deja la ruta cerrada, no abierta.
10. Se lee el estado, se decide y el `UPDATE` incluye `WHERE status = <lo leído>`. Si otra petición lo cambió, afecta 0 filas → `409`. Como está en una transacción junto con la inserción del historial, si falla el `UPDATE` no se escribe historial.
11. La petición está bien formada y el usuario puede hacerla; es el **estado del recurso** el que la impide. `400` es para entrada inválida.
12. Los nombres de columna no son parámetros: hay que usar una lista blanca. En `LIKE` el usuario puede incluir `%` y `_` que son comodines aunque estén parametrizados; se escapan.
13. Borrar un usuario dejaría tickets, comentarios e historial sin autor (o los borraría en cascada). Se desactiva: conserva la trazabilidad y revoca sus sesiones.
14. Romper a propósito una defensa y comprobar que alguna prueba falla. Encontró que la prueba de concurrencia seguía en verde sin la condición `status = from`; se reemplazó por una de lectura obsoleta determinista.
15. Bloqueo de cuenta ajeno por 15 min (temporal, límite por IP), refresh tokens vencidos sin purgar, falso positivo de reuso con dos pestañas (el frontend lo serializa), tickets de un técnico que cambió de rol, rate limit en memoria (una instancia). Están documentados en `docs/security.md`.
16. Swagger expone todo el contrato de la API y facilita el reconocimiento a un atacante. Es más seguro que falle al arrancar que depender de que alguien recuerde apagarlo.
17. Nada como gestor: `canManage` exige ser TECHNICIAN actualmente. Seguirá viendo el ticket (sigue asignado) pero no cambiarlo; un ADMIN debe reasignarlo. Una asignación antigua no puede dar poder.
18. Para un orden determinista: con empate en la fecha, la base puede devolver filas en orden distinto entre consultas, y un ticket aparecería en dos páginas o en ninguna.

## 6. Para la entrevista
*"Hice un backend NestJS con autenticación JWT de 15 minutos más refresh tokens opacos y rotativos en cookie httpOnly, con detección de reuso. La autorización es por defecto cerrada con guards globales, por rol, y por propiedad dentro de la propia consulta SQL para evitar IDOR: un ticket ajeno responde 404 igual que uno inexistente. El cambio de estado usa concurrencia optimista y transacción con un historial que la base impide modificar. Revisé el proyecto contra OWASP Top 10 y API Top 10, y validé mis pruebas rompiendo las defensas a propósito: así descubrí que mi prueba de concurrencia no protegía nada y la corregí."*
