import { Type } from '@nestjs/common';
import { EntityManager } from 'typeorm';
import { Pet } from '../../src/pets/entities/pet.entity';

export function mockProvider<T extends object>(type: Type<T>): jest.Mocked<T> {
  const mock: Record<string, jest.Mock> = {};
  for (const name of Object.getOwnPropertyNames(type.prototype))
    if (name !== 'constructor' && typeof type.prototype[name] === 'function')
      mock[name] = jest.fn().mockResolvedValue([]);
  return mock as jest.Mocked<T>;
}

export const context = Object.create(EntityManager.prototype) as EntityManager;
export const transactions = {
  run: <T>(work: (manager: EntityManager) => Promise<T>) => work(context),
};
export function pet(overrides: Partial<Pet> = {}): Pet {
  return Object.assign(
    new Pet(),
    {
      id: 'pet',
      user_id: 'owner',
      name: 'Luna',
      species: 'dog',
      breed: null,
      birth_date: null,
      photo_url: null,
      device_id: null,
      created_at: new Date('2026-01-01T00:00:00Z'),
      updated_at: new Date('2026-01-01T00:00:00Z'),
    },
    overrides,
  );
}
