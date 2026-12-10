# Guía de estudio · Fase 1

Cómo usarla: lee cada sección, intenta responder las preguntas del final **sin mirar** y después compara.

## 1. Conceptos clave

**Monolito modular.** Una sola aplicación desplegable, dividida internamente en módulos con responsabilidades claras. Es más simple de probar y desplegar que los microservicios, y suficiente mientras no haya equipos ni escalas distintas por módulo.

**Reverse proxy (Nginx).** Recibe las peticiones de internet y las reenvía a servidores internos. Centraliza TLS (HTTPS), compresión y cabeceras de seguridad, y evita exponer el backend y la base de datos.

**Redes Docker internas.** Un contenedor solo puede hablar con los de sus mismas redes. Nginx ve al backend; solo el backend ve a Postgres. Reduce el daño si algo se compromete.

**Mismo dominio para web y API.** `midominio.cl` sirve Angular y `midominio.cl/api` la API. Las cookies httpOnly funcionan sin configuración especial y casi no hay CORS.

**UUID como clave primaria.** Identificador no secuencial ni adivinable. Ayuda contra IDOR, pero **no reemplaza** comprobar que el recurso es del usuario.

**Borrado lógico (soft delete).** Se marca `deleted_at` en vez de borrar la fila. Conserva historial y permite recuperar. Toda consulta normal debe filtrar `deleted_at IS NULL`.

**Claves foráneas y `ON DELETE`.** `RESTRICT` impide borrar algo que está referenciado; `CASCADE` borra lo dependiente. Usamos `RESTRICT` para no perder historial, y `CASCADE` solo en `refresh_tokens`.

**Índices.** Aceleran lectura de columnas que se filtran u ordenan (estado, prioridad, `created_by`...) a costa de algo de espacio y de velocidad al escribir. Se crean según las consultas reales.

**IDOR / BOLA.** Acceder a un recurso ajeno cambiando el id en la URL. Se evita verificando la propiedad en el servidor. Si el recurso es ajeno respondemos `404`, no `403`, para no revelar que existe.

**401 vs 403.** `401`: no sé quién eres (sin sesión válida). `403`: sé quién eres, pero no tienes permiso.

**Códigos útiles:** `201` creado, `204` sin contenido, `400` entrada inválida, `404` no existe (o no tienes acceso), `409` conflicto (email duplicado, transición de estado inválida), `429` demasiadas peticiones.

**Commits convencionales.** `tipo(alcance): descripción`. Tipos: feat, fix, docs, test, refactor, chore, ci, build. Hacen el historial legible y permiten automatizar versiones y changelogs.

**GitHub Flow.** `main` siempre desplegable y protegida; ramas cortas; Pull Request; CI en verde; merge con squash.

**Squash merge.** Aplasta todos los commits de un PR en uno solo en `main`.

**Rama protegida.** Regla de GitHub que bloquea push directo y exige condiciones (por ejemplo, CI verde) para hacer merge.

**CI (Integración Continua).** Cada cambio se verifica automáticamente (lint, tests, build) antes de integrarse. **CD** es llevar ese cambio verificado a producción automáticamente (Fase 6).

## 2. El archivo `ci.yml` línea por línea

```yaml
name: CI
```
Nombre del workflow; es lo que ves en la pestaña *Actions*.

```yaml
on:
  push:
  pull_request:
```
Disparadores: se ejecuta en cada `push` (a cualquier rama) y en cada Pull Request. Con ambos, una rama con PR abierto corre dos veces; es aceptable (repo público = minutos gratis).

```yaml
permissions:
  contents: read
```
Mínimo privilegio: el token automático del workflow solo puede **leer** el repo. Si alguien inyectara código malicioso en un paso, no podría escribir en el repositorio.

```yaml
concurrency:
  group: ci-${{ github.ref }}
  cancel-in-progress: true
```
Si haces push varias veces seguidas a la misma rama, cancela las ejecuciones viejas y deja solo la última. Ahorra tiempo.

```yaml
jobs:
  detect:
    runs-on: ubuntu-latest
    timeout-minutes: 5
    outputs: ...
```
Un *job* es un conjunto de pasos que corre en una máquina virtual nueva (`ubuntu-latest`). `timeout-minutes` evita que un job colgado consuma tiempo indefinidamente. `detect` revisa si existen `backend/package.json` y `frontend/package.json` y publica el resultado como *output* para los otros jobs.

```yaml
- uses: actions/checkout@v7
  with:
    persist-credentials: false
```
Descarga el código del repo en la máquina. `persist-credentials: false` evita dejar el token guardado en la configuración de git donde un paso posterior podría usarlo.

```yaml
- id: check
  run: |
    echo "backend=$([ -f backend/package.json ] && echo true || echo false)" >> "$GITHUB_OUTPUT"
```
Comprueba si el archivo existe (`[ -f ... ]`) y escribe `backend=true` o `backend=false` en `$GITHUB_OUTPUT`, el mecanismo oficial para pasar valores entre pasos y jobs.

```yaml
backend:
  needs: detect
  if: needs.detect.outputs.backend == 'true'
```
`needs` hace que espere a `detect`. `if` hace que el job se **salte** si el proyecto no existe. Un job saltado cuenta como pasado para la protección de rama. Cuando existan los proyectos, se activan solos.

```yaml
defaults:
  run:
    working-directory: backend
```
Todos los comandos `run` se ejecutan dentro de `backend/`.

```yaml
- uses: actions/setup-node@v7
  with:
    node-version-file: .nvmrc
    cache: npm
    cache-dependency-path: backend/package-lock.json
```
Instala Node con la versión escrita en `.nvmrc` (una sola fuente de verdad). `cache: npm` guarda la caché de descargas de npm entre ejecuciones; la clave se calcula con el hash de `package-lock.json`, así que la caché se renueva solo cuando cambian las dependencias.

```yaml
- run: npm ci
- run: npm run lint
- run: npm run test:ci
- run: npm run build
```
`npm ci` instala **exactamente** lo que dice `package-lock.json`, borra `node_modules` antes y falla si el lock no coincide con `package.json`: instalaciones reproducibles. `npm install` puede modificar el lock. Después vienen lint, tests y build; si cualquiera falla, el job queda en rojo y los siguientes pasos no corren.

El job `frontend` es idéntico con su carpeta.

## 3. Comandos Git de esta fase

| Comando | Qué hace |
|---|---|
| `git init -b main` | Crea el repo local con la rama `main` |
| `git add <archivos>` / `git commit -m "..."` | Prepara y registra un cambio |
| `git remote add origin <url>` | Registra la dirección del repo remoto |
| `git push -u origin main` | Sube la rama y la deja enlazada (`-u`) para futuros push/pull |
| `git switch -c feat/x` | Crea y cambia a una rama nueva |
| `git log --oneline` | Historial resumido |

## 4. Preguntas de repaso (respóndelas sin mirar)

1. ¿Qué contenedor es el único con puertos expuestos y por qué Postgres no debe estarlo?
2. ¿Por qué un monolito modular y no microservicios para este proyecto?
3. ¿Por qué los usuarios se desactivan en vez de borrarse? ¿Qué pasaría en `ticket_status_history` con un `DELETE`?
4. ¿Qué diferencia hay entre `401` y `403`? Un ejemplo de cada uno.
5. Un USER pide `GET /tickets/<uuid ajeno>`. ¿Qué responde la API y por qué?
6. ¿Para qué sirve el UUID si de todos modos hay que verificar la propiedad del recurso?
7. Escribe el mensaje de commit para "arreglé que el logout no invalidaba el refresh token".
8. ¿Por qué `main` no admite push directo aunque trabajes solo?
9. Si subes un `.env` por error a un repo público y lo borras en el commit siguiente, ¿estás a salvo?
10. ¿Por qué `npm ci` y no `npm install` en CI?
11. ¿Qué hace `permissions: contents: read` y qué riesgo reduce?
12. ¿Cómo se decide cuándo se renueva la caché de npm?
13. ¿Por qué un job saltado no bloquea el merge, y cuándo dejarán de saltarse?

## 5. Respuestas modelo

1. **Nginx.** Si Postgres estuviera expuesto, cualquiera podría intentar conectarse y probar contraseñas. Así, el único camino a los datos pasa por el backend, que valida y autoriza.
2. Menos complejidad para desarrollar, probar y desplegar; los módulos mantienen el orden. Microservicios añadirían red, despliegues y observabilidad sin beneficio a esta escala.
3. Usuarios, tickets, comentarios e historial están enlazados por claves foráneas. Un `DELETE` fallaría (`RESTRICT`) o dejaría el historial sin saber quién hizo el cambio. Desactivar bloquea el acceso y conserva la auditoría.
4. `401`: nadie ha iniciado sesión, o el token expiró. `403`: un USER intenta `GET /users`, que es solo para ADMIN.
5. `404`. Un `403` le confirmaría que ese ticket existe.
6. El UUID impide que alguien adivine ids ajenos por enumeración, pero si lo conoce (se filtró, está en un enlace), sin la verificación de propiedad accedería igual. Son dos capas.
7. `fix(auth): revoke refresh token on logout`.
8. Para que el código siempre pase por el CI antes de llegar a `main`; evita errores propios apurados y deja un historial por funcionalidad. Además es la base del despliegue automático.
9. No. El secreto sigue en commits anteriores y puede haber sido copiado. Hay que **rotarlo** (cambiar la contraseña o llave) y, si hace falta, reescribir la historia.
10. `npm ci` es reproducible: instala lo del lock, parte de cero y falla si hay discrepancias. `npm install` puede alterar el lock y dar resultados distintos.
11. Limita el token del workflow a solo lectura. Si un paso se comprometiera, no podría modificar el repo ni publicar nada.
12. Con el hash de `package-lock.json`: cambia el lock, se crea una caché nueva.
13. GitHub trata los jobs saltados como exitosos para los *required checks*. Dejarán de saltarse cuando existan `backend/package.json` y `frontend/package.json`.

## 6. Para la entrevista
Frase corta: *"Diseñé el sistema antes de programarlo: modelo de datos, contrato de la API con roles y códigos de respuesta, y un pipeline de CI que se activa solo cuando cada proyecto existe. Trabajo con GitHub Flow y commits convencionales."*
