export type NodeEnv = 'development' | 'production' | 'test';

export interface Env {
  NODE_ENV: NodeEnv;
  PORT: number;
  DB_HOST: string;
  DB_PORT: number;
  DB_NAME: string;
  DB_APP_USER: string;
  DB_APP_PASSWORD: string;
}

const NODE_ENVS: readonly string[] = ['development', 'production', 'test'];

function text(
  config: Record<string, unknown>,
  key: string,
  errors: string[],
): string {
  const value = config[key];
  if (typeof value !== 'string' || value.trim() === '') {
    errors.push(`${key} is required`);
    return '';
  }
  return value;
}

function port(
  config: Record<string, unknown>,
  key: string,
  fallback: number,
  errors: string[],
): number {
  const raw = config[key];
  if (raw === undefined || raw === '') return fallback;
  const value = Number(raw);
  if (!Number.isInteger(value) || value < 1 || value > 65535) {
    errors.push(`${key} must be an integer between 1 and 65535`);
    return fallback;
  }
  return value;
}

/** Validates process.env at startup: the app refuses to boot with a bad config. */
export function validateEnv(config: Record<string, unknown>): Env {
  const errors: string[] = [];

  const nodeEnv = config.NODE_ENV ?? 'development';
  if (typeof nodeEnv !== 'string' || !NODE_ENVS.includes(nodeEnv)) {
    errors.push(`NODE_ENV must be one of: ${NODE_ENVS.join(', ')}`);
  }

  const env: Env = {
    NODE_ENV: nodeEnv as NodeEnv,
    PORT: port(config, 'PORT', 3000, errors),
    DB_HOST: text(config, 'DB_HOST', errors),
    DB_PORT: port(config, 'DB_PORT', 5432, errors),
    DB_NAME: text(config, 'DB_NAME', errors),
    DB_APP_USER: text(config, 'DB_APP_USER', errors),
    DB_APP_PASSWORD: text(config, 'DB_APP_PASSWORD', errors),
  };

  if (errors.length > 0) {
    throw new Error(`Invalid environment configuration: ${errors.join('; ')}`);
  }
  return env;
}
