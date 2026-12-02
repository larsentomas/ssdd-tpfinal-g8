import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { TransactionContext } from '../database/transaction.executor';
import { EmailDelivery } from '../notifications/entities/email-delivery.entity';
import { NotificationRule } from '../notifications/entities/notification-rule.entity';
import { PushDelivery } from '../notifications/entities/push-delivery.entity';
import { RuleType } from '../notifications/notification-engine';
import { Pet } from './entities/pet.entity';
@Injectable()
export class PetsRepository {
  constructor(@InjectRepository(Pet) private readonly repository: Repository<Pet>) {}
  async findOwned([id, userId]: [id: string, userId: string], context?: TransactionContext) {
    const parameters = { id, userId };
    return (context ?? this.repository.manager)
      .getRepository(Pet)
      .createQueryBuilder('pets')
      .select('*')
      .where('id=:id AND user_id=:userId', parameters)
      .getRawMany<Pet>();
  }
  async countOwned([userId]: [userId: string], context?: TransactionContext) {
    const parameters = { userId };
    return (context ?? this.repository.manager)
      .getRepository(Pet)
      .createQueryBuilder('pets')
      .select('count(*)::int total')
      .where('user_id=:userId', parameters)
      .getRawMany<{ total: number }>();
  }
  async listOwned(
    [userId, limit, offset]: [userId: string, limit: number, offset: number],
    context?: TransactionContext,
  ) {
    const parameters = { userId, limit, offset };
    return (context ?? this.repository.manager)
      .getRepository(Pet)
      .createQueryBuilder('pets')
      .select('*')
      .where('user_id=:userId', parameters)
      .orderBy('created_at', 'DESC')
      .addOrderBy('id', 'ASC')
      .limit(parameters.limit)
      .offset(parameters.offset)
      .getRawMany<Pet>();
  }
  async insertPet(
    [id, userId, name, species, breed, birthDate, photoUrl]: [
      id: string,
      userId: string,
      name: string,
      species: string,
      breed: string | null,
      birthDate: string | null,
      photoUrl: string | null,
    ],
    context?: TransactionContext,
  ) {
    const parameters = { id, userId, name, species, breed, birthDate, photoUrl };
    return (
      await (context ?? this.repository.manager)
        .getRepository(Pet)
        .createQueryBuilder()
        .insert()
        .values({
          id: parameters.id,
          user_id: parameters.userId,
          name: parameters.name,
          species: parameters.species,
          breed: parameters.breed,
          birth_date: parameters.birthDate,
          photo_url: parameters.photoUrl,
        })
        .returning('*')
        .execute()
    ).raw as Pet[];
  }
  async createDefaultRules([petId]: [petId: string], context?: TransactionContext) {
    await (context ?? this.repository.manager).getRepository(NotificationRule).insert(
      ['low_battery', 'offline', 'back_online'].map((type) => ({
        pet_id: petId,
        type: type as RuleType,
      })),
    );
  }
  async lockPet([id]: [id: string], context?: TransactionContext) {
    const parameters = { id };
    return (context ?? this.repository.manager)
      .getRepository(Pet)
      .createQueryBuilder('pets')
      .select('id')
      .where('id=:id', parameters)
      .setLock('pessimistic_write')
      .getRawMany<Pick<Pet, 'id'>>();
  }
  async updatePet(
    [id, userId, name, species, breed, birthDate, photoUrl]: [
      id: string,
      userId: string,
      name: string,
      species: string,
      breed: string | null,
      birthDate: string | null,
      photoUrl: string | null,
    ],
    context?: TransactionContext,
  ) {
    const parameters = { id, userId, name, species, breed, birthDate, photoUrl };
    return (
      await (context ?? this.repository.manager)
        .getRepository(Pet)
        .createQueryBuilder()
        .update()
        .set({
          name: () => ':name',
          species: () => ':species',
          breed: () => ':breed',
          birth_date: () => ':birthDate',
          photo_url: () => ':photoUrl',
          updated_at: () => 'now()',
        })
        .where('id=:id AND user_id=:userId', parameters)
        .setParameters(parameters)
        .returning('*')
        .execute()
    ).raw as Pet[];
  }
  async lockOwnedPet([id, userId]: [id: string, userId: string], context?: TransactionContext) {
    const parameters = { id, userId };
    return (context ?? this.repository.manager)
      .getRepository(Pet)
      .createQueryBuilder('pets')
      .select('id')
      .where('id=:id AND user_id=:userId', parameters)
      .setLock('pessimistic_write')
      .getRawMany<Pick<Pet, 'id'>>();
  }
  async cancelPushForPet([petId]: [petId: string], context?: TransactionContext) {
    const parameters = { petId };
    return (
      await (context ?? this.repository.manager)
        .getRepository(PushDelivery)
        .createQueryBuilder()
        .update()
        .set({ status: () => "'cancelled'" })
        .where(
          "status='pending' AND notification_id IN (SELECT id FROM notifications WHERE pet_id=:petId)",
          parameters,
        )
        .setParameters(parameters)
        .execute()
    ).raw as PushDelivery[];
  }
  async cancelEmailForPet([petId]: [petId: string], context?: TransactionContext) {
    const parameters = { petId };
    return (
      await (context ?? this.repository.manager)
        .getRepository(EmailDelivery)
        .createQueryBuilder()
        .update()
        .set({ status: () => "'cancelled'" })
        .where(
          "status IN ('pending','processing') AND notification_id IN (SELECT id FROM notifications WHERE pet_id=:petId)",
          parameters,
        )
        .setParameters(parameters)
        .execute()
    ).raw as EmailDelivery[];
  }
  async deleteOwned([id, userId]: [id: string, userId: string], context?: TransactionContext) {
    const parameters = { id, userId };
    return (
      await (context ?? this.repository.manager)
        .getRepository(Pet)
        .createQueryBuilder()
        .delete()
        .where('id=:id AND user_id=:userId', parameters)
        .execute()
    ).raw;
  }
}
