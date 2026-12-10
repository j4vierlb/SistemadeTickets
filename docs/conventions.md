# Convenciones

## Nombres

| Elemento | Convención | Ejemplo |
|---|---|---|
| Archivos (backend y frontend) | `kebab-case` con sufijo de rol | `tickets.service.ts`, `create-ticket.dto.ts` |
| Clases, interfaces, tipos, enums | `PascalCase` | `TicketsService`, `TicketStatus` |
| Variables y funciones | `camelCase` | `assignedTo`, `findAllByUser()` |
| Constantes y valores de enum | `UPPER_SNAKE_CASE` | `IN_PROGRESS`, `MAX_PAGE_SIZE` |
| Tablas y columnas en BD | `snake_case`, tablas en plural | `ticket_status_history`, `created_by` |
| Rutas REST | sustantivos en plural, `kebab-case`, sin verbos | `/tickets/:id/comments` |
| Variables de entorno | `UPPER_SNAKE_CASE` | `DATABASE_URL`, `JWT_ACCESS_SECRET` |
| Migraciones | timestamp + descripción | `1733750000000-create-users-table.ts` |

Idioma: código y nombres de ramas en **inglés**; descripciones de commits y Pull Requests, documentación y textos de la interfaz en **español**. El tipo del commit (`feat`, `fix`...) siempre va en inglés porque así lo define el estándar.

## Commits convencionales

Formato: `tipo(alcance opcional): descripción en español, en tercera persona o infinitivo, en minúscula y sin punto final`

| Tipo | Cuándo |
|---|---|
| `feat` | Funcionalidad nueva |
| `fix` | Corrección de un error |
| `docs` | Solo documentación |
| `test` | Agregar o corregir tests |
| `refactor` | Cambio interno sin alterar el comportamiento |
| `chore` | Mantenimiento (dependencias, configuración) |
| `ci` | Pipelines de GitHub Actions |
| `build` | Docker, sistema de build |

Ejemplos:

```
feat(tickets): agrega validación de transiciones de estado
fix(auth): revoca el refresh token al cerrar sesión
docs: agrega diagrama ER del modelo de datos
ci: cachea las dependencias de npm en el workflow
```

Reglas: un commit = un cambio lógico; descripción de 72 caracteres o menos; nunca incluir secretos ni archivos `.env`.

## Ramas (GitHub Flow)

- `main` está **protegida**: siempre desplegable, sin push directo. Solo entra código por Pull Request con CI en verde.
- Cada cambio vive en una rama corta creada desde `main`, con el formato `tipo/descripcion-corta`:
  `feat/ticket-crud`, `fix/login-lockout`, `docs/architecture`, `ci/base-pipeline`.
- Flujo: rama → commits → Pull Request → CI pasa → merge con **squash** → se borra la rama.
- Tags de versión (`v1.0.0`) solo cuando haya un despliegue que merezca marca.

## Decisión tomada: GitHub Flow en vez de GitFlow

GitFlow (con `develop`, `release/*`, `hotfix/*`) sirve para equipos con versiones que conviven. Aquí hay una sola persona y un solo entorno de producción, así que se descartó por exceso de ceremonia.

## Notas técnicas del backend (NestJS 12)

- El proyecto es **ESM**: los imports relativos terminan en `.js` (`import { X } from './x.js'`) y no existe `__dirname` (se usa `import.meta.dirname`).
- Los tests usan **Vitest** (`vi.fn()` en lugar de `jest.fn()`); la sintaxis `describe/it/expect` y Supertest son los mismos que en Jest.
- Tres scripts que el CI exige de cada proyecto: `lint`, `test:ci` y `build`. Los tests de integración corren con `test:e2e` contra una base `*_test`.
- Las propiedades de relaciones entre entidades se tipan como `Relation<T>` para evitar errores de referencia circular en ESM.
- Las variables de entorno se validan al arrancar (`validateEnv`); la app no inicia con una configuración incompleta o insegura.
