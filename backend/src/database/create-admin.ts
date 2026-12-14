import { DataSource } from 'typeorm';
import { RefreshToken } from '../auth/refresh-token.entity.js';
import { validateEnv } from '../config/env.validation.js';
import { createAdmin } from '../users/create-admin.js';
import { User } from '../users/user.entity.js';
import { UsersService } from '../users/users.service.js';
import { buildDataSourceOptions } from './database.options.js';

// Server-side command to create an ADMIN, the only way to get the first one.
// It is deliberately not an HTTP endpoint.
const env = validateEnv(process.env);
const dataSource = new DataSource(
  buildDataSourceOptions({
    host: env.DB_HOST,
    port: env.DB_PORT,
    database: env.DB_NAME,
    username: env.DB_APP_USER,
    password: env.DB_APP_PASSWORD,
  }),
);

await dataSource.initialize();
try {
  const users = new UsersService(
    dataSource.getRepository(User),
    dataSource.getRepository(RefreshToken),
  );
  const admin = await createAdmin(users, {
    email: process.env.ADMIN_EMAIL,
    password: process.env.ADMIN_PASSWORD,
    fullName: process.env.ADMIN_FULL_NAME,
  });
  console.log(`ADMIN created: ${admin.id}`);
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
} finally {
  await dataSource.destroy();
}
