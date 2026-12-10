import {
  BadRequestException,
  ForbiddenException,
  type ArgumentsHost,
} from '@nestjs/common';
import { AllExceptionsFilter } from './all-exceptions.filter.js';

function run(exception: unknown) {
  const json = vi.fn();
  const status = vi.fn().mockReturnValue({ json });
  const host = {
    switchToHttp: () => ({
      getResponse: () => ({ status }),
      getRequest: () => ({ method: 'GET', path: '/api/x' }),
    }),
  } as unknown as ArgumentsHost;

  new AllExceptionsFilter().catch(exception, host);
  return {
    status: status.mock.calls[0]![0] as number,
    body: json.mock.calls[0]![0],
  };
}

describe('AllExceptionsFilter', () => {
  it('keeps the status and message of known HTTP errors', () => {
    const { status, body } = run(new ForbiddenException('Sin permiso'));
    expect(status).toBe(403);
    expect(body).toEqual({
      statusCode: 403,
      error: 'FORBIDDEN',
      message: 'Sin permiso',
    });
  });

  it('keeps validation messages as a list', () => {
    const { body } = run(
      new BadRequestException(['a debe ser texto', 'b es requerido']),
    );
    expect(body.message).toEqual(['a debe ser texto', 'b es requerido']);
  });

  it('turns an unexpected error into a generic 500 with no internals', () => {
    const error = new Error(
      'connect ECONNREFUSED 10.0.0.5:5432 password=hunter2',
    );
    const { status, body } = run(error);

    expect(status).toBe(500);
    expect(body.message).toBe('Error interno del servidor');
    expect(JSON.stringify(body)).not.toMatch(
      /ECONNREFUSED|hunter2|10\.0\.0\.5|stack/i,
    );
  });

  it('does not leak the message of a thrown non-Error value', () => {
    const { status, body } = run('secret string');
    expect(status).toBe(500);
    expect(JSON.stringify(body)).not.toContain('secret string');
  });

  it('maps 4xx errors from the HTTP layer to a generic message', () => {
    const { status, body } = run({
      status: 413,
      message: 'request entity too large',
    });
    expect(status).toBe(413);
    expect(body.message).toBe('Solicitud inválida');
  });
});
