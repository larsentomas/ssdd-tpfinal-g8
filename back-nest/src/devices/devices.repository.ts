import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { TransactionContext } from '../database/transaction.executor';
import { DeviceStateRecord } from '../notifications/entities/device-state-record.entity';
import { EmailDelivery } from '../notifications/entities/email-delivery.entity';
import { PushDelivery } from '../notifications/entities/push-delivery.entity';
import { RuleStateRecord } from '../notifications/entities/rule-state-record.entity';
import { Pet } from '../pets/entities/pet.entity';
import { DeviceRegistration } from './entities/device-registration.entity';
import { PairingSession } from './entities/pairing-session.entity';
@Injectable()
export class DevicesRepository {
  constructor(
    @InjectRepository(PairingSession) private readonly repository: Repository<PairingSession>,
  ) {}
  async lockPairing([]: [] = [], context?: TransactionContext) {
    // PostgreSQL transaction-scoped lock serializes tenant-wide pairing discovery.
    if (!context) throw new Error('Pairing lock requires a transaction');
    await context.query('SELECT pg_advisory_xact_lock(8001)');
  }
  async expireSessions([]: [] = [], context?: TransactionContext) {
    const parameters = {};
    return (
      await (context ?? this.repository.manager)
        .getRepository(PairingSession)
        .createQueryBuilder()
        .update()
        .set({ status: () => "'expired'" })
        .where("status='active' AND expires_at<=now()", parameters)
        .setParameters(parameters)
        .execute()
    ).raw as PairingSession[];
  }
  async activeSession([]: [] = [], context?: TransactionContext) {
    const parameters = {};
    return (context ?? this.repository.manager)
      .getRepository(PairingSession)
      .createQueryBuilder('pairing_sessions')
      .select('id')
      .where("status='active'", parameters)
      .getRawMany<Pick<PairingSession, 'id'>>();
  }
  async createSession(
    [id, userId, startedAt, expiresAt, baseline]: [
      id: string,
      userId: string,
      startedAt: Date,
      expiresAt: Date,
      baseline: string[],
    ],
    context?: TransactionContext,
  ) {
    const parameters = { id, userId, startedAt, expiresAt, baseline };
    return (
      await (context ?? this.repository.manager)
        .getRepository(PairingSession)
        .createQueryBuilder()
        .insert()
        .values({
          id: parameters.id,
          user_id: parameters.userId,
          started_at: parameters.startedAt,
          expires_at: parameters.expiresAt,
          status: () => "'active'",
          baseline: parameters.baseline,
        })
        .execute()
    ).raw as PairingSession[];
  }
  async latestSession([userId]: [userId: string], context?: TransactionContext) {
    const parameters = { userId };
    return (context ?? this.repository.manager)
      .getRepository(PairingSession)
      .createQueryBuilder('pairing_sessions')
      .select('*')
      .where("user_id=:userId AND status IN ('active','expired')", parameters)
      .orderBy('started_at', 'DESC')
      .limit(1)
      .getRawMany<PairingSession>();
  }
  async registeredDevices([]: [] = [], context?: TransactionContext) {
    const parameters = {};
    return (context ?? this.repository.manager)
      .getRepository(DeviceRegistration)
      .createQueryBuilder('device_registrations')
      .select('device_id')
      .getRawMany<Pick<DeviceRegistration, 'device_id'>>();
  }
  async markAmbiguous([id]: [id: string], context?: TransactionContext) {
    const parameters = { id };
    return (
      await (context ?? this.repository.manager)
        .getRepository(PairingSession)
        .createQueryBuilder()
        .update()
        .set({ status: () => "'ambiguous'" })
        .where('id=:id', parameters)
        .setParameters(parameters)
        .execute()
    ).raw as PairingSession[];
  }
  async registerDevice(
    [deviceId, userId, sessionId]: [deviceId: string, userId: string, sessionId: string | null],
    context?: TransactionContext,
  ) {
    const parameters = { deviceId, userId, sessionId };
    return (
      await (context ?? this.repository.manager)
        .getRepository(DeviceRegistration)
        .createQueryBuilder()
        .insert()
        .values({
          device_id: parameters.deviceId,
          user_id: parameters.userId,
          session_id: parameters.sessionId,
        })
        .execute()
    ).raw as DeviceRegistration[];
  }
  async markCompleted([id]: [id: string], context?: TransactionContext) {
    const parameters = { id };
    return (
      await (context ?? this.repository.manager)
        .getRepository(PairingSession)
        .createQueryBuilder()
        .update()
        .set({ status: () => "'completed'" })
        .where('id=:id', parameters)
        .setParameters(parameters)
        .execute()
    ).raw as PairingSession[];
  }
  async markExpired([id]: [id: string], context?: TransactionContext) {
    const parameters = { id };
    return (
      await (context ?? this.repository.manager)
        .getRepository(PairingSession)
        .createQueryBuilder()
        .update()
        .set({ status: () => "'expired'" })
        .where('id=:id', parameters)
        .setParameters(parameters)
        .execute()
    ).raw as PairingSession[];
  }
  async listRegistered([userId]: [userId: string], context?: TransactionContext) {
    const parameters = { userId };
    return (context ?? this.repository.manager)
      .getRepository(DeviceRegistration)
      .createQueryBuilder('r')
      .select('r.device_id,p.id pet_id')
      .leftJoin(Pet, 'p', 'p.device_id=r.device_id')
      .where('r.user_id=:userId', parameters)
      .getRawMany<{ device_id: string; pet_id: string | null }>();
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
  async lockRegistration(
    [deviceId, userId]: [deviceId: string, userId: string],
    context?: TransactionContext,
  ) {
    const parameters = { deviceId, userId };
    return (context ?? this.repository.manager)
      .getRepository(DeviceRegistration)
      .createQueryBuilder('device_registrations')
      .select('*')
      .where('device_id=:deviceId AND user_id=:userId', parameters)
      .setLock('pessimistic_write')
      .getRawMany<DeviceRegistration>();
  }
  async linkedPet([deviceId]: [deviceId: string], context?: TransactionContext) {
    const parameters = { deviceId };
    return (context ?? this.repository.manager)
      .getRepository(Pet)
      .createQueryBuilder('pets')
      .select('id')
      .where('device_id=:deviceId', parameters)
      .getRawMany<Pick<Pet, 'id'>>();
  }
  async clearRuleState([petId]: [petId: string], context?: TransactionContext) {
    const parameters = { petId };
    return (
      await (context ?? this.repository.manager)
        .getRepository(RuleStateRecord)
        .createQueryBuilder()
        .delete()
        .where('pet_id=:petId', parameters)
        .execute()
    ).raw;
  }
  async clearDeviceState([deviceId]: [deviceId: string], context?: TransactionContext) {
    const parameters = { deviceId };
    return (
      await (context ?? this.repository.manager)
        .getRepository(DeviceStateRecord)
        .createQueryBuilder()
        .delete()
        .where('device_id=:deviceId', parameters)
        .execute()
    ).raw;
  }
  async linkPet(
    [id, deviceId]: [id: string, deviceId: string | null],
    context?: TransactionContext,
  ) {
    const parameters = { id, deviceId };
    return (
      await (context ?? this.repository.manager)
        .getRepository(Pet)
        .createQueryBuilder()
        .update()
        .set({ device_id: () => ':deviceId', updated_at: () => 'now()' })
        .where('id=:id', parameters)
        .setParameters(parameters)
        .returning('*')
        .execute()
    ).raw as Pet[];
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
  async unlinkPet([id]: [id: string], context?: TransactionContext) {
    const parameters = { id };
    return (
      await (context ?? this.repository.manager)
        .getRepository(Pet)
        .createQueryBuilder()
        .update()
        .set({ device_id: () => 'null', updated_at: () => 'now()' })
        .where('id=:id', parameters)
        .setParameters(parameters)
        .execute()
    ).raw as Pet[];
  }
  async ownedLinkedPets([userId]: [userId: string], context?: TransactionContext) {
    const parameters = { userId };
    return (context ?? this.repository.manager)
      .getRepository(Pet)
      .createQueryBuilder('pets')
      .select('id,device_id')
      .where('user_id=:userId AND device_id IS NOT NULL', parameters)
      .getRawMany<Pick<Pet, 'id'> & { device_id: string }>();
  }
}
