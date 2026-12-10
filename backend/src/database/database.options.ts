import type { DataSourceOptions } from 'typeorm';
import { entities } from './entities.js';

export interface DbCredentials {
  host: string;
  port: number;
  database: string;
  username: string;
  password: string;
}

/**
 * Shared connection options. The schema is only ever changed by migrations:
 * `synchronize` stays off in every environment.
 */
export function buildDataSourceOptions(
  credentials: DbCredentials,
): DataSourceOptions {
  return {
    type: 'postgres',
    ...credentials,
    entities,
    synchronize: false,
    uuidExtension: 'pgcrypto',
  };
}
