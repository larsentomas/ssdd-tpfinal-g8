import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import * as argon2 from 'argon2';
import { context, mockProvider, transactions } from '../../test/support/unit';
import { TransactionExecutor } from '../database/transaction.executor';
import { AuthRepository } from './auth.repository';
import { AuthService } from './auth.service';
import { User } from './entities/user.entity';

describe('AuthService', () => {
  let service: AuthService;
  let repository: jest.Mocked<AuthRepository>;
  const jwt = { sign: jest.fn().mockReturnValue('jwt') };
  beforeEach(async () => {
    repository = mockProvider(AuthRepository);
    const module = await Test.createTestingModule({
      providers: [
        AuthService,
        { provide: AuthRepository, useValue: repository },
        { provide: TransactionExecutor, useValue: transactions },
        { provide: JwtService, useValue: jwt },
      ],
    }).compile();
    service = module.get(AuthService);
  });
  test('normalizes identity, hashes password and creates preferences in the same transaction', async () => {
    expect(
      await service.register({
        email: 'TEST@example.com',
        password: 'password123',
        name: ' Test ',
      }),
    ).toEqual({ accessToken: 'jwt', tokenType: 'Bearer', expiresIn: 3600 });
    const [values, transaction] = repository.insertUser.mock.calls[0];
    expect(values).toEqual([
      expect.any(String),
      'test@example.com',
      expect.stringMatching(/^\$argon2id\$/),
      'Test',
      null,
    ]);
    expect(await argon2.verify(values[2], 'password123')).toBe(true);
    expect(transaction).toBe(context);
    expect(repository.createSettings).toHaveBeenCalledWith([values[0]], context);
  });
  test('maps duplicate email', async () => {
    repository.insertUser.mockRejectedValue({ code: '23505' });
    await expect(
      service.register({ email: 'a@b.com', password: 'password123', name: 'A' }),
    ).rejects.toMatchObject({ status: 409 });
    expect(repository.createSettings).not.toHaveBeenCalled();
  });
  test('rejects missing users and invalid passwords', async () => {
    await expect(service.login({ email: 'a@b.com', password: 'wrong' })).rejects.toMatchObject({
      status: 401,
    });
    repository.findByEmail.mockResolvedValue([
      Object.assign(new User(), {
        id: 'user',
        email: 'a@b.com',
        name: 'A',
        phone: null,
        password_hash: await argon2.hash('password123'),
      }),
    ]);
    await expect(service.login({ email: 'a@b.com', password: 'wrong' })).rejects.toMatchObject({
      status: 401,
    });
    expect((await service.login({ email: 'A@b.com', password: 'password123' })).accessToken).toBe(
      'jwt',
    );
    expect(jwt.sign).toHaveBeenCalledWith({ sub: 'user' });
  });
});
