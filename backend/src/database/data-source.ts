import { join } from 'node:path';
import { DataSource } from 'typeorm';
import { buildDataSourceOptions } from './database.options.js';

function required(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return value;
}

/**
 * DataSource used only by the TypeORM CLI (migrations). It connects with the
 * migrator role, which owns the schema; the running app uses a different role.
 */
export default new DataSource({
  ...buildDataSourceOptions({
    host: required('DB_HOST'),
    port: Number(process.env.DB_PORT ?? 5432),
    database: required('DB_NAME'),
    username: required('DB_MIGRATOR_USER'),
    password: required('DB_MIGRATOR_PASSWORD'),
  }),
  migrations: [join(import.meta.dirname, 'migrations', '*.js')],
});
