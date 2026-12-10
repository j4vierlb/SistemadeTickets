import type { INestApplication } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { hash } from 'argon2';
import { DataSource } from 'typeorm';
import { AppModule } from '../../src/app.module.js';
import { configureApp } from '../../src/app.setup.js';
import { buildDataSourceOptions } from '../../src/database/database.options.js';
import { Role } from '../../src/users/role.enum.js';

export const TEST_PASSWORD = 'Password-de-prueba-1';

// Hashed once and reused: users created by the tests all share this password.
const passwordHash = await hash(TEST_PASSWORD);

/** Boots the real application (same HTTP setup as main.ts) against the test database. */
export async function createTestApp(
  env: Record<string, string> = {},
): Promise<NestExpressApplication> {
  Object.assign(process.env, {
    NODE_ENV: 'test',
    THROTTLE_ENABLED: 'false',
    SWAGGER_ENABLED: 'false',
    ...env,
  });
  const moduleRef = await Test.createTestingModule({
    imports: [AppModule],
  }).compile();
  const app = moduleRef.createNestApplication<NestExpressApplication>({
    logger: false,
  });
  configureApp(app);
  await app.init();
  return app;
}

/**
 * Connection as the migrator role, used only by tests to clean up and to set up
 * states the application role cannot create (for example, deleting audit history).
 */
export async function openAdminConnection(): Promise<DataSource> {
  const dataSource = new DataSource(
    buildDataSourceOptions({
      host: required('DB_HOST'),
      port: Number(process.env.DB_PORT ?? 5432),
      database: required('DB_NAME'),
      username: required('DB_MIGRATOR_USER'),
      password: required('DB_MIGRATOR_PASSWORD'),
    }),
  );
  await dataSource.initialize();
  assertTestDatabase(dataSource);
  return dataSource;
}

export async function resetDatabase(admin: DataSource): Promise<void> {
  assertTestDatabase(admin);
  await admin.query(
    'TRUNCATE comments, ticket_status_history, tickets, refresh_tokens, users CASCADE',
  );
}

/** Safety net: these tests wipe tables, so they refuse to run against anything not named *_test. */
function assertTestDatabase(dataSource: DataSource): void {
  const { database } = dataSource.options as { database?: string };
  if (!database?.endsWith('_test')) {
    throw new Error(
      `Refusing to run e2e tests against database "${database}": its name must end in _test`,
    );
  }
}

export async function createUser(
  admin: DataSource,
  data: {
    email: string;
    role?: Role;
    fullName?: string;
    isActive?: boolean;
  },
): Promise<string> {
  const rows: Array<{ id: string }> = await admin.query(
    `INSERT INTO users (email, password_hash, full_name, role, is_active)
     VALUES ($1, $2, $3, $4, $5) RETURNING id`,
    [
      data.email,
      passwordHash,
      data.fullName ?? 'Usuario de prueba',
      data.role ?? Role.USER,
      data.isActive ?? true,
    ],
  );
  return rows[0]!.id;
}

export async function closeApp(app: INestApplication): Promise<void> {
  await app.close();
}

function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Missing environment variable ${name}`);
  return value;
}
