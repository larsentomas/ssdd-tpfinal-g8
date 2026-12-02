import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { TransactionContext } from '../database/transaction.executor';
import { Pet } from '../pets/entities/pet.entity';
import { DeviceStateRecord } from './entities/device-state-record.entity';
import { EmailDelivery } from './entities/email-delivery.entity';
import { NotificationRule } from './entities/notification-rule.entity';
import { NotificationSettings } from './entities/notification-settings.entity';
import { Notification } from './entities/notification.entity';
import { ProcessedEvent } from './entities/processed-event.entity';
import { PushDelivery } from './entities/push-delivery.entity';
import { PushSubscription } from './entities/push-subscription.entity';
import { RuleStateRecord } from './entities/rule-state-record.entity';
import { DeviceState, RuleState, RuleType } from './notification-engine';
@Injectable()
export class NotificationEventsRepository {
  constructor(
    @InjectRepository(ProcessedEvent) private readonly repository: Repository<ProcessedEvent>,
  ) {}
  async recordEvent([id]: [id: string], context?: TransactionContext) {
    const parameters = { id };
    return (
      await (context ?? this.repository.manager)
        .getRepository(ProcessedEvent)
        .createQueryBuilder()
        .insert()
        .values({ id: parameters.id })
        .orIgnore()
        .returning('id')
        .execute()
    ).raw as ProcessedEvent[];
  }
  async lockPetByDevice([deviceId]: [deviceId: string], context?: TransactionContext) {
    const parameters = { deviceId };
    return (context ?? this.repository.manager)
      .getRepository(Pet)
      .createQueryBuilder('pets')
      .select('*')
      .where('device_id=:deviceId', parameters)
      .setLock('pessimistic_write')
      .getRawMany<Pet>();
  }
  async ensureDeviceState([deviceId]: [deviceId: string], context?: TransactionContext) {
    const parameters = { deviceId };
    return (
      await (context ?? this.repository.manager)
        .getRepository(DeviceStateRecord)
        .createQueryBuilder()
        .insert()
        .values({ device_id: parameters.deviceId })
        .orIgnore()
        .execute()
    ).raw as DeviceStateRecord[];
  }
  async lockDeviceState([deviceId]: [deviceId: string], context?: TransactionContext) {
    const parameters = { deviceId };
    return (context ?? this.repository.manager)
      .getRepository(DeviceStateRecord)
      .createQueryBuilder('device_states')
      .select('state')
      .where('device_id=:deviceId', parameters)
      .setLock('pessimistic_write')
      .getRawMany<Pick<DeviceStateRecord, 'state'>>();
  }
  async saveDeviceState(
    [deviceId, state]: [deviceId: string, state: DeviceState],
    context?: TransactionContext,
  ) {
    const parameters = { deviceId, state };
    return (
      await (context ?? this.repository.manager)
        .getRepository(DeviceStateRecord)
        .createQueryBuilder()
        .update()
        .set({ state: () => ':state' })
        .where('device_id=:deviceId', parameters)
        .setParameters(parameters)
        .execute()
    ).raw as DeviceStateRecord[];
  }
  async ensureRuleState([petId]: [petId: string], context?: TransactionContext) {
    const parameters = { petId };
    return (
      await (context ?? this.repository.manager)
        .getRepository(RuleStateRecord)
        .createQueryBuilder()
        .insert()
        .values({ pet_id: parameters.petId })
        .orIgnore()
        .execute()
    ).raw as RuleStateRecord[];
  }
  async lockRuleState([petId]: [petId: string], context?: TransactionContext) {
    const parameters = { petId };
    return (context ?? this.repository.manager)
      .getRepository(RuleStateRecord)
      .createQueryBuilder('rule_states')
      .select('state')
      .where('pet_id=:petId', parameters)
      .setLock('pessimistic_write')
      .getRawMany<Pick<RuleStateRecord, 'state'>>();
  }
  async rules([petId]: [petId: string], context?: TransactionContext) {
    const parameters = { petId };
    return (context ?? this.repository.manager)
      .getRepository(NotificationRule)
      .createQueryBuilder('notification_rules')
      .select('*')
      .where('pet_id=:petId', parameters)
      .getRawMany<NotificationRule>();
  }
  async insertNotification(
    [id, userId, petId, petName, deviceId, type, message, noticeContext]: [
      id: string,
      userId: string,
      petId: string | null,
      petName: string,
      deviceId: string,
      type: RuleType,
      message: string,
      noticeContext: Notification['context'],
    ],
    context?: TransactionContext,
  ) {
    const parameters = { id, userId, petId, petName, deviceId, type, message, noticeContext };
    return (
      await (context ?? this.repository.manager)
        .getRepository(Notification)
        .createQueryBuilder()
        .insert()
        .values({
          id: parameters.id,
          user_id: parameters.userId,
          pet_id: parameters.petId,
          pet_name: parameters.petName,
          device_id: parameters.deviceId,
          type: parameters.type,
          message: parameters.message,
          context: parameters.noticeContext,
        })
        .execute()
    ).raw as Notification[];
  }
  async settings([userId]: [userId: string], context?: TransactionContext) {
    const parameters = { userId };
    return (context ?? this.repository.manager)
      .getRepository(NotificationSettings)
      .createQueryBuilder('notification_settings')
      .select('*')
      .where('user_id=:userId', parameters)
      .getRawMany<NotificationSettings>();
  }
  async subscriptions([userId]: [userId: string], context?: TransactionContext) {
    const parameters = { userId };
    return (context ?? this.repository.manager)
      .getRepository(PushSubscription)
      .createQueryBuilder('push_subscriptions')
      .select('id')
      .where('user_id=:userId', parameters)
      .getRawMany<Pick<PushSubscription, 'id'>>();
  }
  async enqueuePush(
    [id, userId, subscriptionId, notificationId, nextAttemptAt, deferred]: [
      id: string,
      userId: string,
      subscriptionId: string,
      notificationId: string,
      nextAttemptAt: Date,
      deferred: boolean,
    ],
    context?: TransactionContext,
  ) {
    const parameters = { id, userId, subscriptionId, notificationId, nextAttemptAt, deferred };
    return (
      await (context ?? this.repository.manager)
        .getRepository(PushDelivery)
        .createQueryBuilder()
        .insert()
        .values({
          id: parameters.id,
          user_id: parameters.userId,
          subscription_id: parameters.subscriptionId,
          notification_id: parameters.notificationId,
          next_attempt_at: parameters.nextAttemptAt,
          deferred: parameters.deferred,
        })
        .execute()
    ).raw as PushDelivery[];
  }
  async enqueueEmail(
    [id, userId, notificationId, nextAttemptAt, deferred]: [
      id: string,
      userId: string,
      notificationId: string,
      nextAttemptAt: Date,
      deferred: boolean,
    ],
    context?: TransactionContext,
  ) {
    const parameters = { id, userId, notificationId, nextAttemptAt, deferred };
    return (
      await (context ?? this.repository.manager)
        .getRepository(EmailDelivery)
        .createQueryBuilder()
        .insert()
        .values({
          id: parameters.id,
          user_id: parameters.userId,
          notification_id: parameters.notificationId,
          next_attempt_at: parameters.nextAttemptAt,
          deferred: parameters.deferred,
        })
        .execute()
    ).raw as EmailDelivery[];
  }
  async saveRuleState(
    [petId, state]: [petId: string, state: RuleState],
    context?: TransactionContext,
  ) {
    const parameters = { petId, state };
    return (
      await (context ?? this.repository.manager)
        .getRepository(RuleStateRecord)
        .createQueryBuilder()
        .update()
        .set({ state: () => ':state' })
        .where('pet_id=:petId', parameters)
        .setParameters(parameters)
        .execute()
    ).raw as RuleStateRecord[];
  }
  async linkedPets([]: [] = [], context?: TransactionContext) {
    const parameters = {};
    return (context ?? this.repository.manager)
      .getRepository(Pet)
      .createQueryBuilder('pets')
      .select('id,device_id')
      .where('device_id IS NOT NULL', parameters)
      .getRawMany<Pick<Pet, 'id'> & { device_id: string }>();
  }
  async lockPet([id]: [id: string], context?: TransactionContext) {
    const parameters = { id };
    return (context ?? this.repository.manager)
      .getRepository(Pet)
      .createQueryBuilder('pets')
      .select('*')
      .where('id=:id', parameters)
      .setLock('pessimistic_write')
      .getRawMany<Pet>();
  }
  async deviceState([deviceId]: [deviceId: string], context?: TransactionContext) {
    const parameters = { deviceId };
    return (context ?? this.repository.manager)
      .getRepository(DeviceStateRecord)
      .createQueryBuilder('device_states')
      .select('state')
      .where('device_id=:deviceId', parameters)
      .getRawMany<Pick<DeviceStateRecord, 'state'>>();
  }
  async lockLinkedPet(
    [id, deviceId]: [id: string, deviceId: string],
    context?: TransactionContext,
  ) {
    const parameters = { id, deviceId };
    return (context ?? this.repository.manager)
      .getRepository(Pet)
      .createQueryBuilder('pets')
      .select('*')
      .where('id=:id AND device_id=:deviceId', parameters)
      .setLock('pessimistic_write')
      .getRawMany<Pet>();
  }
}
