import { AuthService } from '../src/auth';
import { PetsService } from '../src/pets';
import { DevicesService } from '../src/devices';
import { OvenbirdGateway } from '../src/ovenbird';
import {
  OvenbirdNotFoundError,
  OvenbirdValidationError,
  OvenbirdRateLimitError,
  OvenbirdAuthError,
} from '@ovenbird/node';
describe('authentication service', () => {
  test('hashes password and normalizes email before persistence', async () => {
    const query = jest.fn().mockResolvedValue([]),
      db: any = { source: { transaction: (fn: any) => fn({ query }) } },
      jwt: any = { sign: jest.fn().mockReturnValue('jwt') };
    const result = await new AuthService(db, jwt).register({
      email: 'TEST@example.com',
      password: 'password123',
      name: 'Test',
    });
    const values = query.mock.calls[0][1];
    expect(values[1]).toBe('test@example.com');
    expect(values[2]).toMatch(/^\$argon2id\$/);
    expect(values[2]).not.toBe('password123');
    expect(result.expiresIn).toBe(3600);
  });
  test('maps duplicate email without leaking database errors', async () => {
    const db: any = { source: { transaction: jest.fn().mockRejectedValue({ code: '23505' }) } };
    await expect(
      new AuthService(db, {} as any).register({
        email: 'test@example.com',
        password: 'password123',
        name: 'Test',
      }),
    ).rejects.toMatchObject({ status: 409 });
  });
});
describe('ownership services', () => {
  test('pet lookup always scopes by owner and hides missing records', async () => {
    const query = jest.fn().mockResolvedValue([]),
      pets = new PetsService({ query } as any);
    await expect(pets.owned('owner', 'pet')).rejects.toMatchObject({ status: 404 });
    expect(query.mock.calls[0][1]).toEqual(['pet', 'owner']);
  });
  test('embed authorization runs before the SDK', async () => {
    const db: any = {
        query: jest.fn().mockResolvedValue([{ id: 'pet', device_id: 'own-device' }]),
      },
      ob: any = { embed: jest.fn() },
      pets: any = {};
    await expect(
      new DevicesService(db, ob, pets).embed('owner', { deviceIds: ['foreign'], ttlS: 900 }),
    ).rejects.toMatchObject({ status: 403 });
    expect(ob.embed).not.toHaveBeenCalled();
  });
});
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
