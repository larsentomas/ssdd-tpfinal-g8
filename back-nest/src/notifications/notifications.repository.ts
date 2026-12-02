import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { TransactionContext } from '../database/transaction.executor';
import { EmailDelivery } from './entities/email-delivery.entity';
import { NotificationRule } from './entities/notification-rule.entity';
import { NotificationSettings } from './entities/notification-settings.entity';
import { Notification } from './entities/notification.entity';
import { PushDelivery } from './entities/push-delivery.entity';
import { PushSubscription } from './entities/push-subscription.entity';
type NotificationFeedItem = {
  id: string;
  petId: string | null;
  petName: string;
  deviceId: string;
  type: string;
  message: string;
  context: Record<string, unknown>;
  createdAt: Date;
  readAt: Date | null;
};
@Injectable()
export class NotificationsRepository {
  constructor(
    @InjectRepository(Notification) private readonly repository: Repository<Notification>,
  ) {}
  async settings([userId]: [userId: string], context?: TransactionContext) {
    const parameters = { userId };
    return (context ?? this.repository.manager)
      .getRepository(NotificationSettings)
      .createQueryBuilder('notification_settings')
      .select('timezone,quiet')
      .where('user_id=:userId', parameters)
      .getRawMany<Pick<NotificationSettings, 'timezone' | 'quiet'>>();
  }
  async updateSettings(
    [userId, timezone, quiet]: [
      userId: string,
      timezone: string | null,
      quiet: NotificationSettings['quiet'] | null,
    ],
    context?: TransactionContext,
  ) {
    const parameters = { userId, timezone, quiet };
    return (
      await (context ?? this.repository.manager)
        .getRepository(NotificationSettings)
        .createQueryBuilder()
        .update()
        .set({
          timezone: () => 'COALESCE(:timezone,timezone)',
          quiet: () => 'COALESCE(:quiet::jsonb,quiet)',
        })
        .where('user_id=:userId', parameters)
        .setParameters(parameters)
        .execute()
    ).raw as NotificationSettings[];
  }
  async reschedulePush([userId]: [userId: string], context?: TransactionContext) {
    const parameters = { userId };
    return (
      await (context ?? this.repository.manager)
        .getRepository(PushDelivery)
        .createQueryBuilder()
        .update()
        .set({ next_attempt_at: () => 'now()' })
        .where("user_id=:userId AND status='pending' AND deferred", parameters)
        .setParameters(parameters)
        .execute()
    ).raw as PushDelivery[];
  }
  async rescheduleEmail([userId]: [userId: string], context?: TransactionContext) {
    const parameters = { userId };
    return (
      await (context ?? this.repository.manager)
        .getRepository(EmailDelivery)
        .createQueryBuilder()
        .update()
        .set({ next_attempt_at: () => 'now()' })
        .where("user_id=:userId AND status='pending' AND deferred", parameters)
        .setParameters(parameters)
        .execute()
    ).raw as EmailDelivery[];
  }
  async rules([petId]: [petId: string], context?: TransactionContext) {
    const parameters = { petId };
    return (context ?? this.repository.manager)
      .getRepository(NotificationRule)
      .createQueryBuilder('notification_rules')
      .select('*')
      .where('pet_id=:petId', parameters)
      .orderBy('type', 'ASC')
      .getRawMany<NotificationRule>();
  }
  async updateRule(
    [petId, type, enabled, push, threshold, delaySeconds, cooldownSeconds, email]: [
      petId: string,
      type: string,
      enabled: boolean | null,
      push: boolean | null,
      threshold: number | null,
      delaySeconds: number | null,
      cooldownSeconds: number | null,
      email: boolean | null,
    ],
    context?: TransactionContext,
  ) {
    const parameters = {
      petId,
      type,
      enabled,
      push,
      threshold,
      delaySeconds,
      cooldownSeconds,
      email,
    };
    return (
      await (context ?? this.repository.manager)
        .getRepository(NotificationRule)
        .createQueryBuilder()
        .update()
        .set({
          enabled: () => 'COALESCE(:enabled,enabled)',
          push: () => 'COALESCE(:push,push)',
          threshold: () => 'COALESCE(:threshold,threshold)',
          delay_seconds: () => 'COALESCE(:delaySeconds,delay_seconds)',
          cooldown_seconds: () => 'COALESCE(:cooldownSeconds,cooldown_seconds)',
          email: () => 'COALESCE(:email,email)',
        })
        .where('pet_id=:petId AND type=:type', parameters)
        .setParameters(parameters)
        .returning('*')
        .execute()
    ).raw as NotificationRule[];
  }
  async cancelRuleEmail(
    [petId, type]: [petId: string, type: string],
    context?: TransactionContext,
  ) {
    const parameters = { petId, type };
    return (
      await (context ?? this.repository.manager)
        .getRepository(EmailDelivery)
        .createQueryBuilder()
        .update()
        .set({ status: () => "'cancelled'" })
        .where(
          "status IN ('pending','processing') AND notification_id IN (SELECT id FROM notifications WHERE pet_id=:petId AND type=:type)",
          parameters,
        )
        .setParameters(parameters)
        .execute()
    ).raw as EmailDelivery[];
  }
  async countFeed(
    [userId, petId, type, unread]: [
      userId: string,
      petId: string | null,
      type: string | null,
      unread: string | null,
    ],
    context?: TransactionContext,
  ) {
    const parameters = { userId, petId, type, unread };
    return (context ?? this.repository.manager)
      .getRepository(Notification)
      .createQueryBuilder('notifications')
      .select('count(*)::int total')
      .where(
        "user_id=:userId AND (:petId::uuid IS NULL OR pet_id=:petId) AND (:type::text IS NULL OR type=:type) AND (:unread::text IS NULL OR (read_at IS NULL)=(:unread='true'))",
        parameters,
      )
      .getRawMany<{ total: number }>();
  }
  async listFeed(
    [userId, petId, type, unread, limit, offset]: [
      userId: string,
      petId: string | null,
      type: string | null,
      unread: string | null,
      limit: number,
      offset: number,
    ],
    context?: TransactionContext,
  ) {
    const parameters = { userId, petId, type, unread, limit, offset };
    return (context ?? this.repository.manager)
      .getRepository(Notification)
      .createQueryBuilder('notifications')
      .select(
        'id,pet_id AS "petId",pet_name AS "petName",device_id AS "deviceId",type,message,context,created_at AS "createdAt",read_at AS "readAt"',
      )
      .where(
        "user_id=:userId AND (:petId::uuid IS NULL OR pet_id=:petId) AND (:type::text IS NULL OR type=:type) AND (:unread::text IS NULL OR (read_at IS NULL)=(:unread='true'))",
        parameters,
      )
      .orderBy('created_at', 'DESC')
      .addOrderBy('id', 'ASC')
      .limit(parameters.limit)
      .offset(parameters.offset)
      .getRawMany<NotificationFeedItem>();
  }
  async markRead([id, userId]: [id: string, userId: string], context?: TransactionContext) {
    const parameters = { id, userId };
    return (
      await (context ?? this.repository.manager)
        .getRepository(Notification)
        .createQueryBuilder()
        .update()
        .set({ read_at: () => 'COALESCE(read_at,now())' })
        .where('id=:id AND user_id=:userId', parameters)
        .setParameters(parameters)
        .returning('id,read_at AS "readAt"')
        .execute()
    ).raw as { id: string; readAt: Date }[];
  }
  async subscribe(
    [id, userId, endpoint, keys]: [
      id: string,
      userId: string,
      endpoint: string,
      keys: PushSubscription['keys'],
    ],
    context?: TransactionContext,
  ) {
    // PostgreSQL conditional conflict/update semantics are kept explicit and parameterized.
    const result = await (context ?? this.repository.manager).query(
      'INSERT INTO push_subscriptions(id,user_id,endpoint,keys) VALUES($1,$2,$3,$4) ON CONFLICT(endpoint) DO UPDATE SET keys=EXCLUDED.keys WHERE push_subscriptions.user_id=EXCLUDED.user_id RETURNING id',
      [id, userId, endpoint, keys],
    );
    return result as { id: string }[];
  }
  async unsubscribe([id, userId]: [id: string, userId: string], context?: TransactionContext) {
    const parameters = { id, userId };
    return (
      await (context ?? this.repository.manager)
        .getRepository(PushSubscription)
        .createQueryBuilder()
        .delete()
        .where('id=:id AND user_id=:userId', parameters)
        .execute()
    ).raw;
  }
  async pushCounts([userId]: [userId: string], context?: TransactionContext) {
    const parameters = { userId };
    return (context ?? this.repository.manager)
      .getRepository(PushDelivery)
      .createQueryBuilder('push_deliveries')
      .select(
        "count(*) FILTER(WHERE status='pending')::int pending,count(*) FILTER(WHERE status='failed')::int failed",
      )
      .where('user_id=:userId', parameters)
      .getRawMany<{ pending: number; failed: number }>();
  }
  async emailCounts([userId]: [userId: string], context?: TransactionContext) {
    const parameters = { userId };
    return (context ?? this.repository.manager)
      .getRepository(EmailDelivery)
      .createQueryBuilder('email_deliveries')
      .select(
        "count(*) FILTER(WHERE status IN ('pending','processing'))::int pending,count(*) FILTER(WHERE status='failed')::int failed",
      )
      .where('user_id=:userId', parameters)
      .getRawMany<{ pending: number; failed: number }>();
  }
}
