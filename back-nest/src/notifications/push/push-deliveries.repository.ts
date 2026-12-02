import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { TransactionContext } from '../../database/transaction.executor';
import { NotificationSettings } from '../entities/notification-settings.entity';
import { Notification } from '../entities/notification.entity';
import { PushDelivery } from '../entities/push-delivery.entity';
import { PushSubscription } from '../entities/push-subscription.entity';
@Injectable()
export class PushDeliveriesRepository {
  constructor(
    @InjectRepository(PushDelivery) private readonly repository: Repository<PushDelivery>,
  ) {}
  async dueSubscriptions([]: [] = [], context?: TransactionContext) {
    const parameters = {};
    return (context ?? this.repository.manager)
      .getRepository(PushDelivery)
      .createQueryBuilder('push_deliveries')
      .distinct(true)
      .select('subscription_id')
      .where("status='pending' AND next_attempt_at<=now()", parameters)
      .limit(100)
      .getRawMany<Pick<PushDelivery, 'subscription_id'>>();
  }
  async lockSubscription([id]: [id: string], context?: TransactionContext) {
    const parameters = { id };
    return (context ?? this.repository.manager)
      .getRepository(PushSubscription)
      .createQueryBuilder('push_subscriptions')
      .select('*')
      .where('id=:id', parameters)
      .setLock('pessimistic_write')
      .setOnLocked('skip_locked')
      .getRawMany<PushSubscription>();
  }
  async cancelInvalidDeliveries(
    [subscriptionId]: [subscriptionId: string],
    context?: TransactionContext,
  ) {
    // PostgreSQL conditional conflict/update semantics are kept explicit and parameterized.
    const result = await (context ?? this.repository.manager).query(
      "UPDATE push_deliveries d SET status='cancelled' FROM notifications n WHERE d.notification_id=n.id AND d.subscription_id=$1 AND d.status='pending' AND NOT EXISTS (SELECT 1 FROM notification_rules r JOIN pets p ON p.id=r.pet_id WHERE r.pet_id=n.pet_id AND r.type=n.type AND r.enabled AND r.push AND p.device_id=n.device_id)",
      [subscriptionId],
    );
    return (Array.isArray(result?.[0]) ? result[0] : result) as PushDelivery[];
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
  async deferSubscription(
    [subscriptionId, nextAttemptAt]: [subscriptionId: string, nextAttemptAt: Date],
    context?: TransactionContext,
  ) {
    const parameters = { subscriptionId, nextAttemptAt };
    return (
      await (context ?? this.repository.manager)
        .getRepository(PushDelivery)
        .createQueryBuilder()
        .update()
        .set({ next_attempt_at: () => ':nextAttemptAt', deferred: () => 'true' })
        .where("subscription_id=:subscriptionId AND status='pending'", parameters)
        .setParameters(parameters)
        .execute()
    ).raw as PushDelivery[];
  }
  async pendingDeliveries(
    [subscriptionId]: [subscriptionId: string],
    context?: TransactionContext,
  ) {
    const parameters = { subscriptionId };
    return (context ?? this.repository.manager)
      .getRepository(PushDelivery)
      .createQueryBuilder('d')
      .select('d.*,n.message')
      .innerJoin(Notification, 'n', 'n.id=d.notification_id')
      .where(
        "d.subscription_id=:subscriptionId AND d.status='pending' AND d.next_attempt_at<=now()",
        parameters,
      )
      .orderBy('d.next_attempt_at', 'ASC')
      .addOrderBy('d.id', 'ASC')
      .setLock('pessimistic_write', undefined, ['d'])
      .getRawMany<PushDelivery & { message: string }>();
  }
  async tagDeliveries(
    [ids, deliveryTag]: [ids: string[], deliveryTag: string | null],
    context?: TransactionContext,
  ) {
    const parameters = { ids, deliveryTag };
    return (
      await (context ?? this.repository.manager)
        .getRepository(PushDelivery)
        .createQueryBuilder()
        .update()
        .set({ delivery_tag: () => ':deliveryTag' })
        .where('id=ANY(:ids::uuid[])', parameters)
        .setParameters(parameters)
        .execute()
    ).raw as PushDelivery[];
  }
  async markSent([ids]: [ids: string[]], context?: TransactionContext) {
    const parameters = { ids };
    return (
      await (context ?? this.repository.manager)
        .getRepository(PushDelivery)
        .createQueryBuilder()
        .update()
        .set({ status: () => "'sent'" })
        .where('id=ANY(:ids::uuid[])', parameters)
        .setParameters(parameters)
        .execute()
    ).raw as PushDelivery[];
  }
  async deleteSubscription([id]: [id: string], context?: TransactionContext) {
    const parameters = { id };
    return (
      await (context ?? this.repository.manager)
        .getRepository(PushSubscription)
        .createQueryBuilder()
        .delete()
        .where('id=:id', parameters)
        .execute()
    ).raw;
  }
  async recordFailure(
    [ids, attempts, status, nextAttemptAt]: [
      ids: string[],
      attempts: number,
      status: string,
      nextAttemptAt: Date,
    ],
    context?: TransactionContext,
  ) {
    const parameters = { ids, attempts, status, nextAttemptAt };
    return (
      await (context ?? this.repository.manager)
        .getRepository(PushDelivery)
        .createQueryBuilder()
        .update()
        .set({
          attempts: () => ':attempts',
          status: () => ':status',
          next_attempt_at: () => ':nextAttemptAt',
        })
        .where('id=ANY(:ids::uuid[])', parameters)
        .setParameters(parameters)
        .execute()
    ).raw as PushDelivery[];
  }
}
