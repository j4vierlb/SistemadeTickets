# HelpDesk · Sistema de tickets de soporte TI

Aplicación web para gestionar solicitudes de soporte informático: los usuarios crean tickets, los técnicos los atienden y los administradores supervisan todo el proceso.

> Estado: en desarrollo. Fases 1 (diseño y CI), 2 (base de datos) y 3 (backend seguro) completas.

## Stack previsto

- **Frontend:** Angular + TypeScript
- **Backend:** NestJS + TypeScript, API REST con Swagger
- **Base de datos:** PostgreSQL + TypeORM (migraciones)
- **Infraestructura:** Docker, Nginx, HTTPS con Let's Encrypt, Hetzner
- **CI/CD:** GitHub Actions

## Ejecutar la base de datos en local

```bash
cp .env.example .env            # reemplaza los valores "change-me"
docker compose up -d --wait     # PostgreSQL con sus roles
cd backend && npm ci
npm run db:migrate              # esquema
npm run db:seed                 # datos de prueba (solo desarrollo)
npm run start:dev               # API en http://localhost:3000 (Swagger en /api/docs)
```

### Primer administrador

El registro público solo crea usuarios `USER`, así que el primer `ADMIN` se crea desde el servidor. `read -s` evita que la contraseña quede en el historial de la terminal:

```bash
cd backend
read -rs ADMIN_PASSWORD && export ADMIN_PASSWORD   # escribe la contraseña y pulsa Enter
ADMIN_EMAIL=tu@correo.cl ADMIN_FULL_NAME="Tu Nombre" npm run db:create-admin
unset ADMIN_PASSWORD
```

En producción, donde el proyecto ya viene compilado: `node dist/database/create-admin.js` con las mismas variables. El comando nunca modifica una cuenta existente.

Pruebas:

```bash
cd backend
npm run test:ci                 # unitarias
npm run db:test:setup           # crea y migra la base helpdesk_test (una vez)
npm run test:e2e                # integración contra Postgres real
```

## Documentación

- [Arquitectura](docs/architecture.md)
- [Modelo de datos](docs/data-model.md)
- [API REST](docs/api.md)
- [Convenciones](docs/conventions.md)
- [Respaldos y restauración](docs/runbooks/backup-restore.md)
- Resúmenes de cada fase: [docs/phases/](docs/phases/) · Guías de estudio: [docs/study-guides/](docs/study-guides/)
