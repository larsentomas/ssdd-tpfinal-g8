import { ArgumentsHost, Catch, ExceptionFilter, HttpException } from '@nestjs/common';

@Catch()
export class ProblemFilter implements ExceptionFilter {
  catch(error: unknown, host: ArgumentsHost): void {
    const response = host.switchToHttp().getResponse();
    const status = error instanceof HttpException ? error.getStatus() : 500;
    const body = error instanceof HttpException ? error.getResponse() : null;
    const message =
      typeof body === 'string' ? body : (body as { message?: string | string[] } | null)?.message;
    response
      .status(status)
      .type('application/problem+json')
      .send({
        type: 'about:blank',
        title: status >= 500 ? 'Service error' : 'Request error',
        status,
        detail:
          status >= 500
            ? 'The service could not complete the request.'
            : Array.isArray(message)
              ? message.join('; ')
              : (message ?? 'Request failed.'),
        code:
          typeof body === 'object' && body && 'code' in body
            ? body.code
            : status === 404
              ? 'NOT_FOUND'
              : status === 400
                ? 'VALIDATION_ERROR'
                : `HTTP_${status}`,
        ...(Array.isArray(message)
          ? { errors: message.map((message) => ({ field: message.split(' ')[0], message })) }
          : {}),
      });
  }
}
