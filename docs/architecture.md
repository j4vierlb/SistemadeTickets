# Arquitectura de HelpDesk

Sistema de tickets de soporte TI. Monolito modular (NestJS) + SPA (Angular) + PostgreSQL, desplegado con Docker detrás de Nginx.

## Diagrama

```
                    INTERNET
                       │
                  HTTPS :443  (HTTP :80 → redirige a 443)
                       │
┌──────────────────────┼─────────────── Servidor Hetzner (ufw: 22, 80, 443) ┐
│                      ▼                                                    │
│   ┌──────────────────────────────┐                                        │
│   │ NGINX (contenedor)           │  ← único contenedor con puertos        │
│   │ • TLS (Let's Encrypt)        │    publicados al exterior              │
│   │ • sirve Angular compilado    │                                        │
│   │ • /api/* → proxy al backend  │                                        │
│   └───────────────┬──────────────┘                                        │
│                   │  red Docker interna "app-net"                         │
│                   ▼                                                       │
│   ┌──────────────────────────────┐                                        │
│   │ BACKEND NestJS (contenedor)  │  :3000, sin publicar al host           │
│   │ REST + Swagger (solo dev)    │                                        │
│   └───────────────┬──────────────┘                                        │
│                   │  red Docker interna "db-net"                          │
│                   ▼                                                       │
│   ┌──────────────────────────────┐                                        │
│   │ PostgreSQL (contenedor)      │  :5432, solo visible para el backend   │
│   │ volumen persistente          │                                        │
│   └──────────────────────────────┘                                        │
└───────────────────────────────────────────────────────────────────────────┘
```

## Decisiones

| Decisión | Motivo |
|---|---|
| Nginx es la única puerta de entrada | Backend y BD no quedan expuestos a internet; Nginx centraliza TLS, compresión y cabeceras de seguridad |
| Frontend y API bajo el mismo dominio (`/` y `/api`) | Simplifica cookies httpOnly del refresh token y evita casi todo CORS en producción |
| Dos redes Docker internas (`app-net`, `db-net`) | Nginx no tiene ruta directa a Postgres |
| Monolito modular, no microservicios | Menos complejidad para el alcance (2 a 3 semanas) |
| Carpetas independientes, sin npm workspaces ni Nx | Simplicidad; CI y Dockerfiles directos |
| Sin `AuditModule` en el MVP | La auditoría de negocio es `ticket_status_history`; los eventos de seguridad van a logs estructurados |

## Estructura del monorepo

```
helpdesk/
├── backend/                  # NestJS (su propio package.json)
│   ├── src/
│   │   ├── main.ts
│   │   ├── app.module.ts
│   │   ├── config/           # carga y validación de variables de entorno
│   │   ├── common/           # guards, decorators, filters, interceptors compartidos
│   │   ├── database/         # config TypeORM, migrations/, seeds/
│   │   ├── auth/
│   │   ├── users/
│   │   ├── tickets/
│   │   ├── comments/
│   │   ├── dashboard/
│   │   └── health/
│   └── test/                 # tests e2e (Supertest), desde la Fase 3
├── frontend/                 # Angular (su propio package.json)
│   └── src/app/
│       ├── core/             # interceptors, guards, servicios globales
│       ├── shared/           # componentes reutilizables
│       └── features/         # auth/, tickets/, dashboard/, admin/ (lazy loading)
├── docker/
│   ├── backend.Dockerfile
│   ├── frontend.Dockerfile
│   ├── nginx/
│   └── scripts/              # backup.sh, restore.sh
├── .github/workflows/        # ci.yml, luego deploy
├── docs/                     # arquitectura, modelo de datos, API, guías de estudio
├── docker-compose.yml        # desarrollo
├── docker-compose.prod.yml   # producción (Fase 5)
├── .env.example              # variables de compose y backend (un solo .env en la raíz)
├── .gitignore
└── README.md
```

## Módulos de NestJS

| Módulo | Responsabilidad |
|---|---|
| `ConfigModule` | Lee y valida variables de entorno (la app no arranca si falta una) |
| `DatabaseModule` | Conexión TypeORM y migraciones |
| `AuthModule` | Login, refresh rotativo, logout, guards JWT |
| `UsersModule` | CRUD de usuarios (ADMIN) y roles |
| `TicketsModule` | Tickets, filtros, paginación, asignación e historial de estados |
| `CommentsModule` | Comentarios por ticket |
| `DashboardModule` | Métricas (consultas agregadas) |
| `HealthModule` | Endpoint `/health` |
