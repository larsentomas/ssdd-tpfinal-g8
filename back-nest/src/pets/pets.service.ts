import { Injectable } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { TransactionContext, TransactionExecutor } from '../database/transaction.executor';
import { PetsRepository } from './pets.repository';

import { PageDto } from '../common/dto/page.dto';
import { PetCreateDto } from './dto/create-pet.dto';
import { PetUpdateDto } from './dto/update-pet.dto';

import { fail, pageView, petView } from '../common/views';

@Injectable()
export class PetsService {
  constructor(
    private transactions: TransactionExecutor,
    private repository: PetsRepository,
  ) {}
  async owned(userId: string, id: string, manager?: TransactionContext) {
    const [pet] = await this.repository.findOwned([id, userId], manager);
    if (!pet) fail(404, 'PET_NOT_FOUND', 'Pet not found.');
    return pet;
  }
  async list(userId: string, q: PageDto) {
    const [{ total }] = await this.repository.countOwned([userId]);
    const pets = await this.repository.listOwned([userId, q.limit, (q.page - 1) * q.limit]);
    return pageView(pets.map(petView), q.page, q.limit, total);
  }
  async create(userId: string, d: PetCreateDto) {
    return this.transactions.run(async (m) => {
      const [pet] = await this.repository.insertPet(
        [
          randomUUID(),
          userId,
          d.name,
          d.species,
          d.breed ?? null,
          d.birthDate ?? null,
          d.photoUrl ?? null,
        ],
        m,
      );
      await this.repository.createDefaultRules([pet.id], m);
      return petView(pet);
    });
  }
  async update(userId: string, id: string, d: PetUpdateDto) {
    if (d.name === null || d.species === null)
      fail(400, 'VALIDATION_ERROR', 'Name and species cannot be null.');
    return this.transactions.run(async (m) => {
      await this.repository.lockPet([id], m);
      const p = await this.owned(userId, id, m);
      const [updated] = await this.repository.updatePet(
        [
          id,
          userId,
          d.name ?? p.name,
          d.species ?? p.species,
          d.breed === undefined ? p.breed : d.breed,
          d.birthDate === undefined ? p.birth_date : d.birthDate,
          d.photoUrl === undefined ? p.photo_url : d.photoUrl,
        ],
        m,
      );
      return petView(updated);
    });
  }
  async remove(userId: string, id: string) {
    await this.transactions.run(async (m) => {
      await this.repository.lockOwnedPet([id, userId], m);
      await this.owned(userId, id, m);
      await this.repository.cancelPushForPet([id], m);
      await this.repository.cancelEmailForPet([id], m);
      await this.repository.deleteOwned([id, userId], m);
    });
  }
}
