import {
  OvenbirdAuthError,
  OvenbirdNotFoundError,
  OvenbirdRateLimitError,
  OvenbirdValidationError,
} from '@ovenbird/node';
import { OvenbirdGateway } from './ovenbird.gateway';
describe('Ovenbird error translation', () => {
  test.each([
    [new OvenbirdNotFoundError(404, 'missing', 'secret details'), 404],
    [new OvenbirdValidationError(422, 'invalid', 'secret details'), 422],
    [new OvenbirdRateLimitError(429, 'rate', 'secret details', 1000), 429],
    [new OvenbirdAuthError(401, 'auth', 'secret details'), 502],
    [new Error('network secret'), 503],
  ])('maps provider failure without exposing details', async (error, status) => {
    process.env.OVENBIRD_MODE = 'mock';
    const gateway = new OvenbirdGateway();
    await expect(gateway.call(() => Promise.reject(error))).rejects.toMatchObject({ status });
    try {
      await gateway.call(() => Promise.reject(error));
    } catch (e: any) {
      expect(JSON.stringify(e.getResponse())).not.toContain('secret');
    }
  });
});
