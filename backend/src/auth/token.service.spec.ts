import { JwtService } from '@nestjs/jwt';
import { TokenService } from './token.service.js';

describe('TokenService', () => {
  const service = new TokenService(new JwtService({ secret: 'x'.repeat(40) }));

  it('generates unpredictable, unique refresh tokens', () => {
    const tokens = new Set(
      Array.from({ length: 50 }, () => service.generateRefreshToken().token),
    );
    expect(tokens.size).toBe(50);
    for (const token of tokens) expect(token.length).toBeGreaterThanOrEqual(43); // 256 bits in base64url
  });

  it('stores a hash that matches the token but is not the token', () => {
    const { token, hash } = service.generateRefreshToken();
    expect(hash).not.toBe(token);
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
    expect(service.hashToken(token)).toBe(hash);
  });

  it('puts only the user id in the access token', async () => {
    const jwt = new JwtService({ secret: 'x'.repeat(40) });
    const token = await new TokenService(jwt).signAccessToken('user-id');
    const payload = jwt.decode<Record<string, unknown>>(token);
    expect(Object.keys(payload).sort()).toEqual(['iat', 'sub']);
  });
});
