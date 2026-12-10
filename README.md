# HelpDesk · Sistema de tickets de soporte TI

Aplicación web para gestionar solicitudes de soporte informático: los usuarios crean tickets, los técnicos los atienden y los administradores supervisan todo el proceso.

> Estado: en desarrollo. Fase 1 (diseño y pipeline base).

## Stack previsto

- **Frontend:** Angular + TypeScript
- **Backend:** NestJS + TypeScript, API REST con Swagger
- **Base de datos:** PostgreSQL + TypeORM (migraciones)
- **Infraestructura:** Docker, Nginx, HTTPS con Let's Encrypt, Hetzner
- **CI/CD:** GitHub Actions

## Documentación

- [Arquitectura](docs/architecture.md)
- [Modelo de datos](docs/data-model.md)
- [API REST](docs/api.md)
- [Convenciones](docs/conventions.md)
