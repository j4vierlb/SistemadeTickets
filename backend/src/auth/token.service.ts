import { Injectable } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { createHash, randomBytes } from 'node:crypto';

@Injectable()
export class TokenService {
  constructor(private readonly jwt: JwtService) {}

  /** Short-lived signed JWT. The user's role is not embedded: it is read from the database on each request. */
  signAccessToken(userId: string): Promise<string> {
    return this.jwt.signAsync({ sub: userId });
  }

  /** Opaque random refresh token. Only its hash is stored, so a database leak does not expose usable tokens. */
  generateRefreshToken(): { token: string; hash: string } {
    const token = randomBytes(32).toString('base64url');
    return { token, hash: this.hashToken(token) };
  }

  /** SHA-256 is enough here: the input is 256 bits of randomness, not a guessable password. */
  hashToken(token: string): string {
    return createHash('sha256').update(token).digest('hex');
  }
}
