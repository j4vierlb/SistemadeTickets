import type { NestExpressApplication } from '@nestjs/platform-express';
import { JwtService } from '@nestjs/jwt';
import request from 'supertest';
import type { DataSource } from 'typeorm';
import { JWT_AUDIENCE, JWT_ISSUER } from '../src/auth/auth.constants.js';
import { Role } from '../src/users/role.enum.js';
import {
  TEST_PASSWORD,
  createTestApp,
  createUser,
  openAdminConnection,
  resetDatabase,
} from './helpers/test-app.js';

const GENERIC_LOGIN_ERROR =
  'Credenciales inválidas o cuenta bloqueada temporalmente';

describe('Auth (e2e)', () => {
  let app: NestExpressApplication;
  let admin: DataSource;
  const http = () => request(app.getHttpServer());

  beforeAll(async () => {
    admin = await openAdminConnection();
    app = await createTestApp();
  });
  afterAll(async () => {
    await app.close();
    await admin.destroy();
  });
  beforeEach(() => resetDatabase(admin));

  const login = (email: string, password = TEST_PASSWORD) =>
    http().post('/api/auth/login').send({ email, password });

  const cookieOf = (response: request.Response): string => {
    const cookies = response.headers['set-cookie'] as unknown as string[];
    return cookies.find((c) => c.startsWith('refresh_token='))!.split(';')[0]!;
  };

  describe('POST /api/auth/register', () => {
    const valid = {
      email: 'Nueva.Persona@Example.com ',
      password: 'Una-clave-segura-1',
      fullName: ' Nueva Persona ',
    };

    it('creates a USER, normalizes input and never returns the hash', async () => {
      const response = await http()
        .post('/api/auth/register')
        .send(valid)
        .expect(201);

      expect(response.body).toEqual({
        id: expect.any(String),
        email: 'nueva.persona@example.com',
        fullName: 'Nueva Persona',
        role: Role.USER,
      });
      expect(JSON.stringify(response.body)).not.toMatch(/hash|password/i);
    });

    it('stores an argon2id hash, not the password', async () => {
      await http().post('/api/auth/register').send(valid).expect(201);
      const [row] = await admin.query(
        'SELECT password_hash FROM users WHERE email = $1',
        ['nueva.persona@example.com'],
      );
      expect(row.password_hash).toMatch(/^\$argon2id\$/);
      expect(row.password_hash).not.toContain(valid.password);
    });

    it('rejects a role in the body instead of ignoring it (mass assignment)', async () => {
      const response = await http()
        .post('/api/auth/register')
        .send({ ...valid, role: 'ADMIN' })
        .expect(400);
      expect(response.body.message).toContain('property role should not exist');
    });

    it('answers 409 for a duplicate email, even with different casing', async () => {
      await http().post('/api/auth/register').send(valid).expect(201);
      await http()
        .post('/api/auth/register')
        .send({ ...valid, email: 'NUEVA.PERSONA@example.com' })
        .expect(409);
    });

    it.each([
      ['too short', 'Corta1'],
      ['without a digit', 'Solo-letras-aqui'],
      ['without a letter', '1234567890123'],
      ['too long', 'a1'.repeat(70)],
    ])('rejects a password that is %s', async (_label, password) => {
      await http()
        .post('/api/auth/register')
        .send({ ...valid, password })
        .expect(400);
    });
  });

  describe('POST /api/auth/login', () => {
    beforeEach(async () => {
      await createUser(admin, { email: 'ana@example.com' });
    });

    it('returns an access token and sets a hardened refresh cookie', async () => {
      const response = await login('ana@example.com').expect(200);

      expect(response.body).toMatchObject({
        accessToken: expect.any(String),
        tokenType: 'Bearer',
        expiresIn: 900,
        user: { email: 'ana@example.com', role: Role.USER },
      });
      // The refresh token must never travel in the body.
      expect(JSON.stringify(response.body)).not.toContain('refresh');

      const cookie = (
        response.headers['set-cookie'] as unknown as string[]
      )[0]!;
      expect(cookie).toMatch(/^refresh_token=/);
      expect(cookie).toMatch(/HttpOnly/i);
      expect(cookie).toMatch(/SameSite=Strict/i);
      expect(cookie).toMatch(/Path=\/api\/auth/);
    });

    it('stores only a hash of the refresh token', async () => {
      const response = await login('ana@example.com').expect(200);
      const raw = cookieOf(response).split('=')[1]!;
      const rows = await admin.query('SELECT token_hash FROM refresh_tokens');
      expect(rows).toHaveLength(1);
      expect(rows[0].token_hash).not.toBe(raw);
      expect(rows[0].token_hash).toMatch(/^[0-9a-f]{64}$/);
    });

    it('gives the same answer for a wrong password and an unknown email', async () => {
      const wrongPassword = await login(
        'ana@example.com',
        'incorrecta-123',
      ).expect(401);
      const unknownEmail = await login('nadie@example.com').expect(401);

      expect(wrongPassword.body).toEqual(unknownEmail.body);
      expect(wrongPassword.body.message).toBe(GENERIC_LOGIN_ERROR);
    });

    it('rejects an inactive account even with the right password', async () => {
      await createUser(admin, { email: 'baja@example.com', isActive: false });
      await login('baja@example.com').expect(401);
    });

    it('rejects unknown fields in the body', async () => {
      await http()
        .post('/api/auth/login')
        .send({
          email: 'ana@example.com',
          password: TEST_PASSWORD,
          admin: true,
        })
        .expect(400);
    });

    it('rejects a body with a non-string password (injection-shaped input)', async () => {
      await http()
        .post('/api/auth/login')
        .send({ email: 'ana@example.com', password: { $ne: '' } })
        .expect(400);
    });
  });

  describe('account lockout', () => {
    beforeEach(async () => {
      await createUser(admin, { email: 'bloqueable@example.com' });
    });

    it('locks the account after 5 failures, even for the right password', async () => {
      for (let i = 0; i < 5; i++) {
        await login('bloqueable@example.com', 'incorrecta-123').expect(401);
      }
      const response = await login('bloqueable@example.com').expect(401);
      expect(response.body.message).toBe(GENERIC_LOGIN_ERROR);

      const [row] = await admin.query(
        "SELECT locked_until > now() AS locked FROM users WHERE email = 'bloqueable@example.com'",
      );
      expect(row.locked).toBe(true);
    });

    it('lets the user in again once the lock expires, and resets the counter', async () => {
      for (let i = 0; i < 5; i++) {
        await login('bloqueable@example.com', 'incorrecta-123');
      }
      await admin.query(
        "UPDATE users SET locked_until = now() - interval '1 minute' WHERE email = 'bloqueable@example.com'",
      );

      await login('bloqueable@example.com').expect(200);
      const [row] = await admin.query(
        "SELECT failed_login_attempts, locked_until FROM users WHERE email = 'bloqueable@example.com'",
      );
      expect(row.failed_login_attempts).toBe(0);
      expect(row.locked_until).toBeNull();
    });

    it('a successful login resets earlier failures', async () => {
      for (let i = 0; i < 4; i++) {
        await login('bloqueable@example.com', 'incorrecta-123');
      }
      await login('bloqueable@example.com').expect(200);
      // Four more failures would lock only if the counter had not been reset.
      for (let i = 0; i < 4; i++) {
        await login('bloqueable@example.com', 'incorrecta-123');
      }
      await login('bloqueable@example.com').expect(200);
    });

    it('counts concurrent failures atomically', async () => {
      await Promise.all(
        Array.from({ length: 5 }, () =>
          login('bloqueable@example.com', 'incorrecta-123'),
        ),
      );
      await login('bloqueable@example.com').expect(401);
    });
  });

  describe('access token verification', () => {
    let userId: string;
    const secret = () => process.env.JWT_ACCESS_SECRET!;
    const me = (token: string) =>
      http().get('/api/auth/me').set('Authorization', `Bearer ${token}`);

    beforeEach(async () => {
      userId = await createUser(admin, { email: 'ana@example.com' });
    });

    it('accepts a valid token', async () => {
      const { body } = await login('ana@example.com');
      const response = await me(body.accessToken).expect(200);
      expect(response.body).toMatchObject({ id: userId, role: Role.USER });
    });

    it('rejects a missing header, a wrong scheme and garbage', async () => {
      await http().get('/api/auth/me').expect(401);
      await http()
        .get('/api/auth/me')
        .set('Authorization', 'Basic abc')
        .expect(401);
      await me('not.a.jwt').expect(401);
    });

    it('rejects an expired token', async () => {
      const token = await new JwtService({ secret: secret() }).signAsync(
        { sub: userId, exp: Math.floor(Date.now() / 1000) - 60 },
        { issuer: JWT_ISSUER, audience: JWT_AUDIENCE },
      );
      await me(token).expect(401);
    });

    it('rejects a token signed with another secret', async () => {
      const token = await new JwtService({
        secret: 'otra-clave-distinta-de-al-menos-32-caracteres',
      }).signAsync(
        { sub: userId },
        { issuer: JWT_ISSUER, audience: JWT_AUDIENCE },
      );
      await me(token).expect(401);
    });

    it('rejects a token with the wrong audience', async () => {
      const token = await new JwtService({ secret: secret() }).signAsync(
        { sub: userId },
        { issuer: JWT_ISSUER, audience: 'otro-sistema', expiresIn: 60 },
      );
      await me(token).expect(401);
    });

    it('rejects an unsigned token (alg "none")', async () => {
      const encode = (value: object) =>
        Buffer.from(JSON.stringify(value)).toString('base64url');
      const token = `${encode({ alg: 'none', typ: 'JWT' })}.${encode({
        sub: userId,
        iss: JWT_ISSUER,
        aud: JWT_AUDIENCE,
        exp: Math.floor(Date.now() / 1000) + 600,
      })}.`;
      await me(token).expect(401);
    });

    it('rejects a token whose subject is not a UUID instead of failing with a 500', async () => {
      const token = await new JwtService({ secret: secret() }).signAsync(
        { sub: "1' OR '1'='1" },
        { issuer: JWT_ISSUER, audience: JWT_AUDIENCE, expiresIn: 60 },
      );
      await me(token).expect(401);
    });

    it('stops accepting a still-valid token once the user is deactivated', async () => {
      const { body } = await login('ana@example.com');
      await me(body.accessToken).expect(200);

      await admin.query('UPDATE users SET is_active = false WHERE id = $1', [
        userId,
      ]);
      await me(body.accessToken).expect(401);
    });
  });

  describe('refresh token rotation', () => {
    beforeEach(async () => {
      await createUser(admin, { email: 'ana@example.com' });
    });
    const refresh = (cookie?: string) => {
      const req = http().post('/api/auth/refresh');
      return cookie ? req.set('Cookie', cookie) : req;
    };

    it('issues a new access token and a different refresh token', async () => {
      const first = await login('ana@example.com');
      const second = await refresh(cookieOf(first)).expect(200);

      expect(second.body.accessToken).toEqual(expect.any(String));
      expect(cookieOf(second)).not.toBe(cookieOf(first));
    });

    it('treats reuse of a spent token as theft and revokes every session', async () => {
      const first = await login('ana@example.com');
      const rotated = await refresh(cookieOf(first)).expect(200);

      // The attacker (or a stale client) replays the first token...
      await refresh(cookieOf(first)).expect(401);
      // ...and the legitimate, newer token is revoked too.
      await refresh(cookieOf(rotated)).expect(401);
    });

    it('lets only one of two concurrent refreshes win', async () => {
      const first = await login('ana@example.com');
      const results = await Promise.all([
        refresh(cookieOf(first)),
        refresh(cookieOf(first)),
      ]);
      expect(results.map((r) => r.status).sort((a, b) => a - b)).toEqual([
        200, 401,
      ]);
    });

    it('rejects a missing, unknown or expired token', async () => {
      await refresh().expect(401);
      await refresh('refresh_token=desconocido').expect(401);

      const session = await login('ana@example.com');
      await admin.query(
        "UPDATE refresh_tokens SET expires_at = now() - interval '1 minute'",
      );
      await refresh(cookieOf(session)).expect(401);
    });

    it('does not renew the session of a deactivated user', async () => {
      const session = await login('ana@example.com');
      await admin.query('UPDATE users SET is_active = false');
      await refresh(cookieOf(session)).expect(401);
    });
  });

  describe('POST /api/auth/logout', () => {
    beforeEach(async () => {
      await createUser(admin, { email: 'ana@example.com' });
    });

    it('revokes the refresh token and clears the cookie', async () => {
      const session = await login('ana@example.com');
      const response = await http()
        .post('/api/auth/logout')
        .set('Cookie', cookieOf(session))
        .expect(204);
      expect(
        (response.headers['set-cookie'] as unknown as string[])[0],
      ).toMatch(/^refresh_token=;/);

      await http()
        .post('/api/auth/refresh')
        .set('Cookie', cookieOf(session))
        .expect(401);
    });

    it('is idempotent and needs no session', async () => {
      await http().post('/api/auth/logout').expect(204);
      await http()
        .post('/api/auth/logout')
        .set('Cookie', 'refresh_token=desconocido')
        .expect(204);
    });
  });
});
