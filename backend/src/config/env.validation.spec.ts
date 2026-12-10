import { validateEnv } from './env.validation.js';

const valid = {
  DB_HOST: 'localhost',
  DB_NAME: 'helpdesk',
  DB_APP_USER: 'helpdesk_app',
  DB_APP_PASSWORD: 'secret',
};

describe('validateEnv', () => {
  it('applies defaults for NODE_ENV and ports', () => {
    const env = validateEnv(valid);
    expect(env.NODE_ENV).toBe('development');
    expect(env.PORT).toBe(3000);
    expect(env.DB_PORT).toBe(5432);
  });

  it('parses numeric ports given as strings', () => {
    const env = validateEnv({ ...valid, PORT: '4000', DB_PORT: '5433' });
    expect(env.PORT).toBe(4000);
    expect(env.DB_PORT).toBe(5433);
  });

  it('reports every missing variable at once', () => {
    expect(() => validateEnv({})).toThrow(
      /DB_HOST is required.*DB_NAME is required.*DB_APP_USER is required.*DB_APP_PASSWORD is required/,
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
});
