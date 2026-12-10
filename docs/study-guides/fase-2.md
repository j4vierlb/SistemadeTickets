# Guía de estudio · Fase 2: Base de datos

Intenta responder las preguntas del final sin mirar y después compara.

## 1. Conceptos clave

**ORM y entidad.** TypeORM mapea clases TypeScript a tablas (`@Entity`) y propiedades a columnas (`@Column`). Las relaciones se declaran con `@ManyToOne` y `@JoinColumn`.

**Migración.** Un archivo versionado con `up()` (aplica el cambio) y `down()` (lo revierte). El esquema de producción cambia solo ejecutando migraciones, que quedan registradas en la tabla `migrations`. Ventajas: reproducible, revisable en un PR y reversible.

**`synchronize: true` y por qué no.** TypeORM compara entidades con la BD y la altera sola. Puede borrar columnas con datos. Solo sirve para bases desechables; aquí está fijo en `false`.

**Generar vs escribir migraciones.** `migration:generate` compara entidades con la BD y produce el SQL. Revísala siempre antes de aplicarla. Para cosas que el ORM no modela (como `REVOKE`) se escribe a mano.

**Dos roles de BD: migrator y app.** El `migrator` es dueño del esquema y ejecuta DDL (`CREATE`, `ALTER`). La `app` solo hace DML (`SELECT/INSERT/UPDATE/DELETE`). Si alguien explota una inyección SQL en la API, no puede borrar tablas ni cambiar el esquema.

**`ALTER DEFAULT PRIVILEGES`.** Dice "cada tabla que cree el migrator darle automáticamente estos permisos a la app". Evita tener que hacer `GRANT` después de cada migración.

**Tabla de solo añadir (append-only).** `REVOKE UPDATE, DELETE` sobre `ticket_status_history` para el rol de la app. Aunque el código tuviera un bug, la BD impide alterar la auditoría.

**`CHECK` constraint.** Regla que la BD verifica en cada escritura (por ejemplo `status IN (...)`). Es la última línea de defensa: aunque el código falle, no entra un dato inválido.

**UUID con `gen_random_uuid()`.** La BD genera el identificador. Extensión `pgcrypto` creada en la inicialización.

**Borrado lógico con `@DeleteDateColumn`.** `softRemove()` rellena `deleted_at`, y las consultas de TypeORM filtran esas filas solas. Se pueden incluir con `withDeleted: true`.

**Índices.** Aceleran filtros y ordenamientos a costa de espacio y de escrituras algo más lentas. Los índices compuestos `(ticket_id, created_at)` sirven para "los comentarios de un ticket, ordenados".

**`ON DELETE RESTRICT` vs `CASCADE`.** `RESTRICT` impide borrar el padre mientras haya hijos; `CASCADE` borra los hijos. Usamos `CASCADE` solo en `refresh_tokens`.

**Relation<T> en ESM.** Con módulos ES y entidades que se referencian entre sí (`User` ↔ `Ticket`) hay que tipar las propiedades de relación como `Relation<User>` para evitar un error de inicialización circular.

**Postgres en Docker.** Los scripts de `/docker-entrypoint-initdb.d` se ejecutan **solo la primera vez** que se crea el volumen. Si cambias el script, hay que borrar el volumen (`docker compose down -v`) para que se ejecute de nuevo (¡borra los datos!).

**Publicar un puerto: `127.0.0.1:5433:5432`.** Formato `IP-host:puerto-host:puerto-contenedor`. Con `127.0.0.1` solo tu propia máquina puede conectarse. Sin esa IP escucharía en todas las interfaces.

**Respaldo lógico.** `pg_dump` exporta esquema y datos. Formato `custom` + `pg_restore` permite restaurar selectivamente. Un respaldo no probado no cuenta como respaldo.

## 2. Flujo de trabajo

```bash
docker compose up -d --wait          # levanta Postgres
npm run db:migrate                   # aplica migraciones pendientes
npm run db:seed                      # datos de prueba
# Cambiaste una entidad:
npm run db:migration:generate -- src/database/migrations/NombreDelCambio
# Revísala, luego:
npm run db:migrate
npm run db:revert                    # deshace la última migración
./docker/scripts/backup.sh           # respaldo
./docker/scripts/restore.sh <archivo.dump>   # restaurar en base nueva
```

## 3. Comandos útiles

| Comando | Qué hace |
|---|---|
| `docker compose ps` | Estado de los servicios |
| `docker compose logs db` | Logs de Postgres |
| `docker compose exec db psql -U <usuario> -d helpdesk` | Consola SQL |
| `docker compose down` | Apaga (conserva el volumen) |
| `docker compose down -v` | Apaga **y borra los datos** |
| `\dt`, `\d tickets`, `\du` (en psql) | Listar tablas, describir una tabla, listar roles |

## 4. Preguntas de repaso

1. ¿Por qué `synchronize` está en `false` y qué lo reemplaza?
2. ¿Qué diferencia hay entre el rol `migrator` y el rol `app`? ¿Qué pasa si la API sufre una inyección SQL?
3. ¿Para qué sirve `ALTER DEFAULT PRIVILEGES`?
4. ¿Por qué quitamos `UPDATE` y `DELETE` sobre `ticket_status_history` para la app?
5. ¿Por qué ponemos `CHECK` en la BD si ya validamos en el código?
6. ¿Qué es el borrado lógico y qué hay que recordar al consultar tickets?
7. ¿Qué significa `127.0.0.1:5433:5432` y por qué no se publica el puerto en producción?
8. Cambiaste `01-roles.sh` y no pasa nada al hacer `docker compose up`. ¿Por qué?
9. ¿Cuál es la diferencia entre `migration:generate` y escribir una migración a mano? ¿Cuándo usas cada una?
10. ¿Cómo comprobaste que el respaldo sirve? ¿Por qué el script no restaura sobre la base real por defecto?
11. ¿Para qué sirve el `.partial` en el script de respaldo?
12. ¿Por qué los seeds se niegan a ejecutarse con `NODE_ENV=production`?

## 5. Respuestas modelo

1. Puede alterar o borrar columnas y datos automáticamente. Lo reemplazan las migraciones: versionadas, revisables y reversibles.
2. El `migrator` es dueño del esquema y hace DDL; la `app` solo lee y escribe filas. Con una inyección SQL, el atacante solo tendría los permisos de la app: no podría borrar tablas ni alterar el esquema (aunque sí tocar datos, por eso también validamos y parametrizamos).
3. Para que las tablas nuevas creadas por el migrator den automáticamente permisos DML a la app, sin un `GRANT` manual en cada migración.
4. Es una auditoría: debe ser inalterable. Aunque el código tenga un bug o lo explote un atacante, la BD impide modificar o borrar el historial.
5. Defensa en profundidad: el código puede tener bugs o puede haber otras vías de escritura (scripts, otro servicio). La BD es la última barrera.
6. En vez de borrar la fila se rellena `deleted_at`. Las consultas de TypeORM ya excluyen esas filas; hay que usar `withDeleted` solo cuando se quiera verlas, y en SQL crudo hay que filtrar `deleted_at IS NULL`.
7. Publica el puerto 5432 del contenedor como 5433 en tu máquina y solo en loopback, así nadie de la red puede conectarse. En producción el backend llega a Postgres por la red interna de Docker y no hace falta publicar nada.
8. Los scripts de `docker-entrypoint-initdb.d` solo corren cuando el volumen está vacío. Hay que hacer `docker compose down -v` para recrearlo (perdiendo datos).
9. `generate` compara entidades con la BD y escribe el SQL (cambios de esquema normales; hay que revisarlo). A mano: cosas que el ORM no modela, como `REVOKE`/`GRANT`, índices parciales o migraciones de datos.
10. Restaurando en una base nueva y comparando el número de filas por tabla, y revisando que el dueño se conservó. El script protege la base real para evitar pérdida de datos por un error de comando; hay que pasar `CONFIRM_OVERWRITE=yes` a propósito.
11. El dump se escribe en un archivo temporal y solo se renombra si `pg_dump` terminó con éxito. Así nunca queda un respaldo a medias que parezca válido.
12. Los seeds crean usuarios con contraseña conocida; en producción sería una puerta abierta.

## 6. Para la entrevista
*"Usé migraciones versionadas con TypeORM y dos roles de base de datos: uno dueño del esquema que solo se usa para migrar y otro con permisos mínimos para la aplicación, que además no puede modificar la tabla de auditoría. Los respaldos con `pg_dump` tienen retención de 7 días y verifiqué la restauración comparando conteos de filas."*
