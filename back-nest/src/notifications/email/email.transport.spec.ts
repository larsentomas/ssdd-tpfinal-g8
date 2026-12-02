import { validateEnvironment } from '../../common/environment';
import { emailFailureDiagnostic } from './email.transport';

describe('safe email diagnostics', () => {
  test('reports SMTP response and network codes without message content', () => {
    expect(emailFailureDiagnostic({ responseCode: 550, response: 'private' })).toBe('SMTP 550');
    expect(emailFailureDiagnostic({ code: 'ECONNRESET', message: 'private' })).toBe('ECONNRESET');
  });

  describe('SMTP environment configuration', () => {
    const base = {
      POSTGRES_PASSWORD: 'database-password',
      JWT_SECRET: 'integration-secret-with-at-least-32-characters',
      OVENBIRD_MODE: 'mock',
    };

    test('accepts a complete SMTP configuration and rejects partial configuration', () => {
      expect(() =>
        validateEnvironment({
          ...base,
          MAIL_HOST: 'smtp.example.test',
          MAIL_PORT: '587',
          MAIL_USER: 'user',
          MAIL_PASSWORD: 'password',
          MAIL_FROM: 'alerts@example.test',
        }),
      ).not.toThrow();
      expect(() => validateEnvironment({ ...base, MAIL_HOST: 'smtp.example.test' })).toThrow(
        'Configure all five MAIL variables',
      );
    });
  });

  test('does not expose arbitrary error fields', () => {
    expect(emailFailureDiagnostic({ code: 'private', message: 'private' })).toContain(
      'check mail configuration',
    );
    expect(emailFailureDiagnostic(null)).toContain('check mail configuration');
  });
});
