import { pushFailureDiagnostic } from './push.transport';

describe('safe push diagnostics', () => {
  test('reports HTTP and known network errors without provider payloads', () => {
    expect(pushFailureDiagnostic({ statusCode: 403, body: 'secret' })).toBe('HTTP 403');
    expect(pushFailureDiagnostic({ code: 'ENOTFOUND', message: 'secret' })).toBe('ENOTFOUND');
  });

  test('does not expose arbitrary error fields or throw on missing errors', () => {
    for (const error of [
      null,
      undefined,
      { code: 'secret', message: 'secret', endpoint: 'secret' },
    ]) {
      expect(pushFailureDiagnostic(error)).not.toContain('secret');
      expect(pushFailureDiagnostic(error)).toContain('check VAPID');
    }
  });
});
