import { ConsoleLogger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module.js';
import { configureApp } from './app.setup.js';
import type { Env } from './config/env.validation.js';

const production = process.env.NODE_ENV === 'production';

const app = await NestFactory.create<NestExpressApplication>(AppModule, {
  // JSON lines in production (easy to collect); readable output in development.
  logger: new ConsoleLogger({
    json: production,
    logLevels: production ? ['log', 'warn', 'error', 'fatal'] : undefined,
    redact: [
      'password',
      'authorization',
      'token',
      'refreshToken',
      'accessToken',
    ],
  }),
});
configureApp(app);

const port = app.get<ConfigService<Env, true>>(ConfigService).get('PORT', {
  infer: true,
});
await app.listen(port);
