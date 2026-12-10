import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuthModule } from './auth/auth.module.js';
import { CommentsModule } from './comments/comments.module.js';
import { validateEnv, type Env } from './config/env.validation.js';
import { buildDataSourceOptions } from './database/database.options.js';
import { DashboardModule } from './dashboard/dashboard.module.js';
import { HealthModule } from './health/health.module.js';
import { TicketsModule } from './tickets/tickets.module.js';
import { UsersModule } from './users/users.module.js';

@Module({
  imports: [
    // `load` runs when the app is created (not when this file is imported), so the
    // environment is validated at startup and tests can set it before booting.
    ConfigModule.forRoot({
      isGlobal: true,
      ignoreEnvFile: true, // variables come from the process environment (node --env-file locally)
      load: [() => validateEnv(process.env)],
    }),
    TypeOrmModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>) =>
        buildDataSourceOptions({
          host: config.get('DB_HOST', { infer: true }),
          port: config.get('DB_PORT', { infer: true }),
          database: config.get('DB_NAME', { infer: true }),
          username: config.get('DB_APP_USER', { infer: true }),
          password: config.get('DB_APP_PASSWORD', { infer: true }),
        }),
    }),
    // Global limit per IP; sensitive routes (login, register) set stricter ones with @Throttle().
    ThrottlerModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>) => ({
        throttlers: [{ ttl: 60_000, limit: 100 }],
        skipIf: () => !config.get('THROTTLE_ENABLED', { infer: true }),
      }),
    }),
    UsersModule,
    AuthModule,
    TicketsModule,
    CommentsModule,
    DashboardModule,
    HealthModule,
  ],
  // This guard is registered in the root module, so it runs before the auth guards.
  providers: [{ provide: APP_GUARD, useClass: ThrottlerGuard }],
})
export class AppModule {}
