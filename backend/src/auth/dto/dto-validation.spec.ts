import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { LoginDto } from './login.dto.js';
import { RegisterDto } from './register.dto.js';

const errorsOf = async <T extends object>(cls: new () => T, input: object) =>
  (
    await validate(plainToInstance(cls, input), {
      whitelist: true,
      forbidNonWhitelisted: true,
    })
  ).flatMap((e) => Object.values(e.constraints ?? {}));

describe('RegisterDto', () => {
  const valid = {
    email: 'ana@example.com',
    password: 'Clave-segura-1',
    fullName: 'Ana',
  };

  it('accepts a valid payload', async () => {
    expect(await errorsOf(RegisterDto, valid)).toEqual([]);
  });

  it('normalizes the email and trims the name', () => {
    const dto = plainToInstance(RegisterDto, {
      ...valid,
      email: '  ANA@Example.COM ',
      fullName: '  Ana  ',
    });
    expect(dto.email).toBe('ana@example.com');
    expect(dto.fullName).toBe('Ana');
  });

  it.each([
    ['9 characters', 'Abcdefg-1'],
    ['no digit', 'Solo-letras-largas'],
    ['no letter', '12345678901234'],
    ['129 characters', `a1${'x'.repeat(127)}`],
  ])('rejects a password with %s', async (_label, password) => {
    expect(
      (await errorsOf(RegisterDto, { ...valid, password })).length,
    ).toBeGreaterThan(0);
  });

  it('accepts non-ASCII letters in the password', async () => {
    expect(
      await errorsOf(RegisterDto, { ...valid, password: 'Contraseña-ñandú-9' }),
    ).toEqual([]);
  });

  it('rejects unknown properties such as role', async () => {
    const errors = await errorsOf(RegisterDto, { ...valid, role: 'ADMIN' });
    expect(errors).toContain('property role should not exist');
  });
});

describe('LoginDto', () => {
  it('rejects a non-string password', async () => {
    expect(
      (await errorsOf(LoginDto, { email: 'a@b.cl', password: { $ne: '' } }))
        .length,
    ).toBeGreaterThan(0);
  });

  it('rejects an empty or oversized password', async () => {
    expect(
      (await errorsOf(LoginDto, { email: 'a@b.cl', password: '' })).length,
    ).toBeGreaterThan(0);
    expect(
      (await errorsOf(LoginDto, { email: 'a@b.cl', password: 'x'.repeat(129) }))
        .length,
    ).toBeGreaterThan(0);
  });
});
