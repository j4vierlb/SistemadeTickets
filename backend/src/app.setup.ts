import { ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import { AllExceptionsFilter } from './common/filters/all-exceptions.filter.js';
import { requestLogger } from './common/middleware/request-logger.middleware.js';
import type { Env } from './config/env.validation.js';

/**
 * Cross-cutting HTTP configuration. Shared by main.ts and the e2e tests so the
 * tests exercise the same security setup as production.
 */
export function configureApp(app: NestExpressApplication): void {
  const config = app.get<ConfigService<Env, true>>(ConfigService);

  // Behind Nginx the client IP comes from X-Forwarded-For: needed for rate limiting and logs.
  const proxies = config.get('TRUST_PROXY', { infer: true });
  if (proxies > 0) app.set('trust proxy', proxies);

  app.use(helmet());
  app.use(cookieParser());
  app.use(requestLogger);

  // Explicit whitelist of origins; credentials are needed for the refresh cookie.
  app.enableCors({
    origin: config.get('CORS_ORIGINS', { infer: true }),
    credentials: true,
    methods: ['GET', 'POST', 'PATCH', 'DELETE'],
    allowedHeaders: ['Content-Type', 'Authorization'],
    maxAge: 600,
  });

  app.setGlobalPrefix('api', { exclude: ['health'] });

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true, // strip properties without a validation decorator
      forbidNonWhitelisted: true, // ...and reject the request instead of ignoring them
      transform: true,
    }),
  );
  app.useGlobalFilters(new AllExceptionsFilter());

  // Run onModuleDestroy hooks (close DB connections) on SIGTERM/SIGINT.
  app.enableShutdownHooks();

  // The environment validation guarantees this is never true in production.
  if (config.get('SWAGGER_ENABLED', { infer: true })) {
    const document = SwaggerModule.createDocument(
      app,
      new DocumentBuilder()
        .setTitle('HelpDesk API')
        .setDescription('API REST del sistema de tickets de soporte TI')
        .setVersion('1.0')
        .addBearerAuth()
        .build(),
    );
    SwaggerModule.setup('api/docs', app, document);
  }
}
