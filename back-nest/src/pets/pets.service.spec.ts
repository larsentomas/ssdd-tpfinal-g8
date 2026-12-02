import { Test } from '@nestjs/testing';
import { context, mockProvider, pet, transactions } from '../../test/support/unit';
import { TransactionExecutor } from '../database/transaction.executor';
import { PetsRepository } from './pets.repository';
import { PetsService } from './pets.service';

describe('PetsService', () => {
  let service: PetsService;
  let repository: jest.Mocked<PetsRepository>;
  beforeEach(async () => {
    repository = mockProvider(PetsRepository);
    const module = await Test.createTestingModule({
      providers: [
        PetsService,
        { provide: PetsRepository, useValue: repository },
        { provide: TransactionExecutor, useValue: transactions },
      ],
    }).compile();
    service = module.get(PetsService);
  });
  test('hides missing and foreign pets', async () => {
    await expect(service.owned('owner', 'pet')).rejects.toMatchObject({ status: 404 });
    expect(repository.findOwned).toHaveBeenCalledWith(['pet', 'owner'], undefined);
  });
  test('creates default rules atomically and exposes only the public pet', async () => {
    repository.insertPet.mockResolvedValue([pet()]);
    const result = await service.create('owner', { name: 'Luna', species: 'dog' });
    expect(result).toMatchObject({
      id: 'pet',
      name: 'Luna',
      createdAt: '2026-01-01T00:00:00.000Z',
    });
    expect(result).not.toHaveProperty('user_id');
    expect(repository.createDefaultRules).toHaveBeenCalledWith(['pet'], context);
    expect(repository.insertPet.mock.calls[0][1]).toBe(context);
  });
  test('paginates by owner with the existing response envelope', async () => {
    repository.countOwned.mockResolvedValue([{ total: 3 }]);
    repository.listOwned.mockResolvedValue([pet()]);
    expect((await service.list('owner', { page: 2, limit: 1 })).meta).toEqual({
      page: 2,
      limit: 1,
      total: 3,
    });
    expect(repository.listOwned).toHaveBeenCalledWith(['owner', 1, 1]);
  });
  test('partial updates retain omitted fields and clear explicit nullable fields', async () => {
    repository.findOwned.mockResolvedValue([
      pet({ breed: 'Mixed', photo_url: 'https://example.com/photo' }),
    ]);
    repository.updatePet.mockResolvedValue([
      pet({ name: 'Sol', photo_url: 'https://example.com/photo' }),
    ]);
    await service.update('owner', 'pet', { name: 'Sol', breed: null });
    expect(repository.updatePet).toHaveBeenCalledWith(
      ['pet', 'owner', 'Sol', 'dog', null, null, 'https://example.com/photo'],
      context,
    );
    expect(repository.lockPet).toHaveBeenCalledWith(['pet'], context);
  });
  test('deletion cancels both channels in the same transaction', async () => {
    repository.findOwned.mockResolvedValue([pet()]);
    await service.remove('owner', 'pet');
    expect(repository.cancelPushForPet).toHaveBeenCalledWith(['pet'], context);
    expect(repository.cancelEmailForPet).toHaveBeenCalledWith(['pet'], context);
    expect(repository.deleteOwned).toHaveBeenCalledWith(['pet', 'owner'], context);
  });
  test('does not delete when the owner check fails', async () => {
    await expect(service.remove('foreign', 'pet')).rejects.toMatchObject({ status: 404 });
    expect(repository.deleteOwned).not.toHaveBeenCalled();
  });
});
