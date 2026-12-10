import { validateEnv } from './env.validation.js';

const valid = {
  DB_HOST: 'localhost',
  DB_NAME: 'helpdesk',
  DB_APP_USER: 'helpdesk_app',
  DB_APP_PASSWORD: 'secret',
  JWT_ACCESS_SECRET: 'x'.repeat(48),
};

describe('validateEnv', () => {
  it('applies safe defaults', () => {
    const env = validateEnv(valid);
    expect(env.NODE_ENV).toBe('development');
    expect(env.PORT).toBe(3000);
    expect(env.DB_PORT).toBe(5432);
    expect(env.JWT_ACCESS_TTL_SECONDS).toBe(900);
    expect(env.REFRESH_TOKEN_TTL_DAYS).toBe(7);
    expect(env.CORS_ORIGINS).toEqual(['http://localhost:4200']);
    expect(env.THROTTLE_ENABLED).toBe(true);
    expect(env.COOKIE_SECURE).toBe(false);
    expect(env.SWAGGER_ENABLED).toBe(true);
  });

  it('parses numeric and boolean values given as strings', () => {
    const env = validateEnv({
      ...valid,
      PORT: '4000',
      DB_PORT: '5433',
      THROTTLE_ENABLED: 'false',
    });
    expect(env.PORT).toBe(4000);
    expect(env.DB_PORT).toBe(5433);
    expect(env.THROTTLE_ENABLED).toBe(false);
  });

  it('reports every missing variable at once', () => {
    expect(() => validateEnv({})).toThrow(
      /JWT_ACCESS_SECRET is required.*DB_HOST is required.*DB_NAME is required.*DB_APP_USER is required.*DB_APP_PASSWORD is required/,
    );
  });

  it('rejects an unknown NODE_ENV', () => {
    expect(() => validateEnv({ ...valid, NODE_ENV: 'staging' })).toThrow(
      /NODE_ENV must be one of/,
    );
  });

  it('rejects an out-of-range port', () => {
    expect(() => validateEnv({ ...valid, DB_PORT: '70000' })).toThrow(
      /DB_PORT must be an integer/,
    );
  });

  it('rejects a short JWT secret', () => {
    expect(() =>
      validateEnv({ ...valid, JWT_ACCESS_SECRET: 'too-short' }),
    ).toThrow(/JWT_ACCESS_SECRET must be at least 32 characters/);
  });

  describe('CORS_ORIGINS', () => {
    it('accepts a comma-separated whitelist', () => {
      const env = validateEnv({
        ...valid,
        CORS_ORIGINS: 'https://a.example.com, http://localhost:4200',
      });
      expect(env.CORS_ORIGINS).toEqual([
        'https://a.example.com',
        'http://localhost:4200',
      ]);
    });

    it.each(['*', 'https://a.example.com/path', 'not-a-url'])(
      'rejects %s',
      (origin) => {
        expect(() => validateEnv({ ...valid, CORS_ORIGINS: origin })).toThrow(
          /CORS_ORIGINS contains an invalid origin/,
        );
      },
    );
  });

  describe('production guards', () => {
    const production = { ...valid, NODE_ENV: 'production' };

    it('defaults to secure cookies and no Swagger', () => {
      const env = validateEnv(production);
      expect(env.COOKIE_SECURE).toBe(true);
      expect(env.SWAGGER_ENABLED).toBe(false);
    });

    it('refuses insecure cookies', () => {
      expect(() =>
        validateEnv({ ...production, COOKIE_SECURE: 'false' }),
      ).toThrow(/COOKIE_SECURE must be true in production/);
    });

    it('refuses Swagger enabled', () => {
      expect(() =>
        validateEnv({ ...production, SWAGGER_ENABLED: 'true' }),
      ).toThrow(/SWAGGER_ENABLED must be false in production/);
    });

    it('refuses disabled rate limiting', () => {
      expect(() =>
        validateEnv({ ...production, THROTTLE_ENABLED: 'false' }),
      ).toThrow(/THROTTLE_ENABLED must be true in production/);
    });
  });
});
