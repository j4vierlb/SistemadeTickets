# Fase 1 · Diseño y pipeline base

## Objetivo
Dejar el diseño del sistema decidido y documentado, y un pipeline de CI listo, antes de escribir código de aplicación.

## Qué se hizo

| Entregable | Archivo |
|---|---|
| Arquitectura, estructura del monorepo y módulos NestJS | [architecture.md](../architecture.md) |
| Modelo de datos (ER en Mermaid, FKs, índices, restricciones) | [data-model.md](../data-model.md) |
| 21 endpoints REST con rol y códigos de respuesta | [api.md](../api.md) |
| Convenciones: nombres, commits convencionales, ramas | [conventions.md](../conventions.md) |
| Pipeline base de CI | [.github/workflows/ci.yml](../../.github/workflows/ci.yml) |
| Repositorio público en GitHub con `main` y flujo por Pull Request | https://github.com/j4vierlb/SistemadeTickets |

## Decisiones tomadas

| Decisión | Elegido | Alternativa descartada | Motivo |
|---|---|---|---|
| Gestión del monorepo | Carpetas independientes con su `package.json` | npm workspaces / Nx | Simplicidad |
| Auditoría | Historial de estados + logs estructurados | `AuditModule` con tabla propia | Alcance |
| Identificadores | UUID como clave primaria | `bigint` + `public_id` | Un solo id, no adivinable |
| Registro de usuarios | Público, rol siempre `USER` | Solo el ADMIN crea usuarios | Que reclutadores prueben la demo |
| Estrategia de ramas | GitHub Flow | GitFlow | Una sola persona, un solo entorno |
| CI sin código aún | Jobs que se saltan si el proyecto no existe | Crear proyectos vacíos antes | No mezclar con las Fases 3 y 4 |
| Versión de Node en CI | 24 LTS, fijada en `.nvmrc` | Node 26 (la local) | Compatibilidad con Nest/Angular; se revisa al crear los proyectos |

## Contrato entre CI y proyectos
Cada proyecto (`backend/`, `frontend/`) debe exponer estos scripts de npm, que el CI llama:

- `npm run lint`
- `npm run test:ci` (tests una sola vez, sin modo watch; en frontend, navegador headless)
- `npm run build`

El detalle de cada comando vive en el `package.json` del proyecto, no en el workflow.

## Pendiente al cerrar la fase
- Activar protección de `main` en GitHub (exigir CI verde y Pull Request) una vez que el workflow haya corrido. Se hace desde *Settings → Branches*.
- Pruebas de integración del backend necesitarán un servicio Postgres en el CI (Fase 3).
- Seguridad en CI (gitleaks, Trivy, npm audit) y publicación de imágenes: Fase 6.
- Posible endurecimiento futuro: fijar las acciones por SHA en vez de por versión mayor.

## Siguiente fase
Fase 2: base de datos (Docker Compose con PostgreSQL, TypeORM, migraciones, seeds de desarrollo, usuario de BD con privilegios mínimos, respaldos).
