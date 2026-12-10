export type NodeEnv = 'development' | 'production' | 'test';

export interface Env {
  NODE_ENV: NodeEnv;
  PORT: number;
  DB_HOST: string;
  DB_PORT: number;
  DB_NAME: string;
  DB_APP_USER: string;
  DB_APP_PASSWORD: string;
  JWT_ACCESS_SECRET: string;
  JWT_ACCESS_TTL_SECONDS: number;
  REFRESH_TOKEN_TTL_DAYS: number;
  CORS_ORIGINS: string[];
  COOKIE_SECURE: boolean;
  LOGIN_MAX_ATTEMPTS: number;
  LOGIN_LOCKOUT_MINUTES: number;
  THROTTLE_ENABLED: boolean;
  TRUST_PROXY: number;
  SWAGGER_ENABLED: boolean;
}

type Config = Record<string, unknown>;

const NODE_ENVS: readonly string[] = ['development', 'production', 'test'];
const MIN_JWT_SECRET_LENGTH = 32;

function text(config: Config, key: string, errors: string[]): string {
  const value = config[key];
  if (typeof value !== 'string' || value.trim() === '') {
    errors.push(`${key} is required`);
    return '';
  }
  return value;
}

function integer(
  config: Config,
  key: string,
  fallback: number,
  [min, max]: [number, number],
  errors: string[],
): number {
  const raw = config[key];
  if (raw === undefined || raw === '') return fallback;
  const value = Number(raw);
  if (!Number.isInteger(value) || value < min || value > max) {
    errors.push(`${key} must be an integer between ${min} and ${max}`);
    return fallback;
  }
  return value;
}

function boolean(
  config: Config,
  key: string,
  fallback: boolean,
  errors: string[],
): boolean {
  const raw = config[key];
  if (raw === undefined || raw === '') return fallback;
  if (raw === 'true' || raw === true) return true;
  if (raw === 'false' || raw === false) return false;
  errors.push(`${key} must be "true" or "false"`);
  return fallback;
}

function origins(config: Config, errors: string[]): string[] {
  const raw = config.CORS_ORIGINS;
  const list =
    typeof raw === 'string' && raw.trim() !== ''
      ? raw.split(',').map((origin) => origin.trim())
      : ['http://localhost:4200'];
  for (const origin of list) {
    try {
      const url = new URL(origin);
      if (url.origin !== origin) throw new Error('not an origin');
    } catch {
      errors.push(
        `CORS_ORIGINS contains an invalid origin "${origin}" (use scheme://host[:port], no wildcards or paths)`,
      );
    }
  }
  return list;
}

/** Validates process.env at startup: the app refuses to boot with an unsafe or incomplete config. */
export function validateEnv(config: Config): Env {
  const errors: string[] = [];

  const nodeEnv = config.NODE_ENV ?? 'development';
  if (typeof nodeEnv !== 'string' || !NODE_ENVS.includes(nodeEnv)) {
    errors.push(`NODE_ENV must be one of: ${NODE_ENVS.join(', ')}`);
  }
  const production = nodeEnv === 'production';

  const jwtSecret = text(config, 'JWT_ACCESS_SECRET', errors);
  if (jwtSecret !== '' && jwtSecret.length < MIN_JWT_SECRET_LENGTH) {
    errors.push(
      `JWT_ACCESS_SECRET must be at least ${MIN_JWT_SECRET_LENGTH} characters (try: openssl rand -base64 48)`,
    );
  }

  const env: Env = {
    NODE_ENV: nodeEnv as NodeEnv,
    PORT: integer(config, 'PORT', 3000, [1, 65535], errors),
    DB_HOST: text(config, 'DB_HOST', errors),
    DB_PORT: integer(config, 'DB_PORT', 5432, [1, 65535], errors),
    DB_NAME: text(config, 'DB_NAME', errors),
    DB_APP_USER: text(config, 'DB_APP_USER', errors),
    DB_APP_PASSWORD: text(config, 'DB_APP_PASSWORD', errors),
    JWT_ACCESS_SECRET: jwtSecret,
    JWT_ACCESS_TTL_SECONDS: integer(
      config,
      'JWT_ACCESS_TTL_SECONDS',
      900,
      [60, 3600],
      errors,
    ),
    REFRESH_TOKEN_TTL_DAYS: integer(
      config,
      'REFRESH_TOKEN_TTL_DAYS',
      7,
      [1, 90],
      errors,
    ),
    CORS_ORIGINS: origins(config, errors),
    COOKIE_SECURE: boolean(config, 'COOKIE_SECURE', production, errors),
    LOGIN_MAX_ATTEMPTS: integer(
      config,
      'LOGIN_MAX_ATTEMPTS',
      5,
      [3, 20],
      errors,
    ),
    LOGIN_LOCKOUT_MINUTES: integer(
      config,
      'LOGIN_LOCKOUT_MINUTES',
      15,
      [1, 1440],
      errors,
    ),
    THROTTLE_ENABLED: boolean(config, 'THROTTLE_ENABLED', true, errors),
    TRUST_PROXY: integer(config, 'TRUST_PROXY', 0, [0, 5], errors),
    SWAGGER_ENABLED: boolean(config, 'SWAGGER_ENABLED', !production, errors),
  };

  if (production) {
    if (!env.COOKIE_SECURE) {
      errors.push('COOKIE_SECURE must be true in production');
    }
    if (env.SWAGGER_ENABLED) {
      errors.push('SWAGGER_ENABLED must be false in production');
    }
    if (!env.THROTTLE_ENABLED) {
      errors.push('THROTTLE_ENABLED must be true in production');
    }
  }

  if (errors.length > 0) {
    throw new Error(`Invalid environment configuration: ${errors.join('; ')}`);
  }
  return env;
}
