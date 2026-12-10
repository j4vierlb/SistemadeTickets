import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { createTestApp } from './helpers/test-app.js';

describe('HTTP security (e2e)', () => {
  let app: NestExpressApplication;
  const http = () => request(app.getHttpServer());

  beforeAll(async () => {
    app = await createTestApp();
  });
  afterAll(() => app.close());

  describe('GET /health', () => {
    it('is public, outside the /api prefix, and reports only the status', async () => {
      const response = await http().get('/health').expect(200);
      expect(response.body).toEqual({ status: 'ok' });
    });
  });

  describe('security headers', () => {
    it('sends Helmet headers and hides the framework', async () => {
      const response = await http().get('/health');
      expect(response.headers['x-content-type-options']).toBe('nosniff');
      expect(response.headers['strict-transport-security']).toBeDefined();
      expect(response.headers['content-security-policy']).toContain(
        "default-src 'self'",
      );
      expect(response.headers['x-frame-options']).toBeDefined();
      expect(response.headers['x-powered-by']).toBeUndefined();
    });
  });

  describe('CORS', () => {
    it('allows a whitelisted origin, with credentials', async () => {
      const response = await http()
        .get('/health')
        .set('Origin', 'http://localhost:4200');
      expect(response.headers['access-control-allow-origin']).toBe(
        'http://localhost:4200',
      );
      expect(response.headers['access-control-allow-credentials']).toBe('true');
    });

    it('does not grant access to any other origin', async () => {
      const response = await http()
        .get('/health')
        .set('Origin', 'https://evil.example');
      expect(response.headers['access-control-allow-origin']).toBeUndefined();
    });

    it('answers a preflight only for whitelisted origins', async () => {
      const allowed = await http()
        .options('/api/auth/login')
        .set('Origin', 'http://localhost:4200')
        .set('Access-Control-Request-Method', 'POST');
      expect(allowed.headers['access-control-allow-origin']).toBe(
        'http://localhost:4200',
      );

      const denied = await http()
        .options('/api/auth/login')
        .set('Origin', 'https://evil.example')
        .set('Access-Control-Request-Method', 'POST');
      expect(denied.headers['access-control-allow-origin']).toBeUndefined();
    });
  });

  describe('error handling', () => {
    it('uses one error shape and never leaks internals', async () => {
      const response = await http().get('/api/does-not-exist').expect(404);
      expect(Object.keys(response.body).sort()).toEqual([
        'error',
        'message',
        'statusCode',
      ]);
    });

    it('answers malformed JSON with a clean 400', async () => {
      const response = await http()
        .post('/api/auth/login')
        .set('Content-Type', 'application/json')
        .send('{"email":')
        .expect(400);
      expect(JSON.stringify(response.body)).not.toMatch(
        /at .*\.js|node_modules/,
      );
    });

    it('rejects an oversized body with 413', async () => {
      await http()
        .post('/api/auth/login')
        .send({ email: 'a@b.cl', password: 'x'.repeat(200_000) })
        .expect(413);
    });
  });

  describe('Swagger', () => {
    it('is not served when disabled', async () => {
      await http().get('/api/docs').expect(404);
    });
  });
});

describe('Production configuration (e2e)', () => {
  it('serves no Swagger', async () => {
    const app = await createTestApp({
      NODE_ENV: 'production',
      COOKIE_SECURE: 'true',
      THROTTLE_ENABLED: 'true',
      SWAGGER_ENABLED: 'false',
    });
    try {
      await request(app.getHttpServer()).get('/api/docs').expect(404);
      await request(app.getHttpServer()).get('/api/docs-json').expect(404);
    } finally {
      await app.close();
    }
  });

  it('refuses to start with Swagger enabled', async () => {
    await expect(
      createTestApp({
        NODE_ENV: 'production',
        COOKIE_SECURE: 'true',
        THROTTLE_ENABLED: 'true',
        SWAGGER_ENABLED: 'true',
      }),
    ).rejects.toThrow(/SWAGGER_ENABLED must be false in production/);
  });

  it('refuses to start with insecure cookies', async () => {
    await expect(
      createTestApp({
        NODE_ENV: 'production',
        COOKIE_SECURE: 'false',
        THROTTLE_ENABLED: 'true',
        SWAGGER_ENABLED: 'false',
      }),
    ).rejects.toThrow(/COOKIE_SECURE must be true in production/);
  });
});
