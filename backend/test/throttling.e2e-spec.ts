import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { createTestApp } from './helpers/test-app.js';

describe('Rate limiting (e2e)', () => {
  let app: NestExpressApplication;

  beforeAll(async () => {
    app = await createTestApp({ THROTTLE_ENABLED: 'true' });
  });
  afterAll(() => app.close());

  it('limits login attempts per IP and tells the client when to retry', async () => {
    const attempt = () =>
      request(app.getHttpServer())
        .post('/api/auth/login')
        .send({ email: 'nadie@example.com', password: 'incorrecta-123' });

    for (let i = 0; i < 5; i++) {
      await attempt().expect(401);
    }
    const blocked = await attempt().expect(429);

    expect(blocked.headers['retry-after']).toBeDefined();
    expect(blocked.body.message).not.toMatch(/Throttler/);
  });

  it('does not rate-limit the health check', async () => {
    for (let i = 0; i < 120; i++) {
      await request(app.getHttpServer()).get('/health').expect(200);
    }
  });
});
