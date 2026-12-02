import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { User } from '../../auth/entities/user.entity';
import { TransactionContext } from '../../database/transaction.executor';
import { Pet } from '../../pets/entities/pet.entity';
import { EmailDelivery } from '../entities/email-delivery.entity';
import { NotificationRule } from '../entities/notification-rule.entity';
import { NotificationSettings } from '../entities/notification-settings.entity';
import { Notification } from '../entities/notification.entity';
@Injectable()
export class EmailDeliveriesRepository {
  constructor(
    @InjectRepository(EmailDelivery) private readonly repository: Repository<EmailDelivery>,
  ) {}
  async recoverClaims([]: [] = [], context?: TransactionContext) {
    const parameters = {};
    return (
      await (context ?? this.repository.manager)
        .getRepository(EmailDelivery)
        .createQueryBuilder()
        .update()
        .set({ status: () => "'pending'", claimed_at: () => 'NULL' })
        .where("status='processing' AND claimed_at < now() - interval '5 minutes'", parameters)
        .setParameters(parameters)
        .execute()
    ).raw as EmailDelivery[];
  }
  async dueDeliveries([]: [] = [], context?: TransactionContext) {
    const parameters = {};
    return (context ?? this.repository.manager)
      .getRepository(EmailDelivery)
      .createQueryBuilder('email_deliveries')
      .select('id')
      .where("status='pending' AND next_attempt_at<=now()", parameters)
      .orderBy('next_attempt_at', 'ASC')
      .addOrderBy('id', 'ASC')
      .limit(100)
      .getRawMany<Pick<EmailDelivery, 'id'>>();
  }
  async lockDelivery([id]: [id: string], context?: TransactionContext) {
    const parameters = { id };
    return (context ?? this.repository.manager)
      .getRepository(EmailDelivery)
      .createQueryBuilder('d')
      .select('d.*,n.message,n.pet_name,n.type,u.email')
      .innerJoin(Notification, 'n', 'n.id=d.notification_id')
      .innerJoin(User, 'u', 'u.id=d.user_id')
      .where("d.id=:id AND d.status='pending' AND d.next_attempt_at<=now()", parameters)
      .setLock('pessimistic_write', undefined, ['d'])
      .setOnLocked('skip_locked')
      .getRawMany<
        EmailDelivery & { message: string; pet_name: string; type: string; email: string }
      >();
  }
  async deliveryRule([id, type]: [id: string, type: string], context?: TransactionContext) {
    const parameters = { id, type };
    return (context ?? this.repository.manager)
      .getRepository(NotificationRule)
      .createQueryBuilder('r')
      .select('r.enabled,r.email,p.device_id')
      .innerJoin(Pet, 'p', 'p.id=r.pet_id')
      .where('p.id=(SELECT pet_id FROM notifications WHERE id=:id) AND r.type=:type', parameters)
      .getRawMany<{ enabled: boolean; email: boolean; device_id: string | null }>();
  }
  async cancelDelivery([id]: [id: string], context?: TransactionContext) {
    const parameters = { id };
    return (
      await (context ?? this.repository.manager)
        .getRepository(EmailDelivery)
        .createQueryBuilder()
        .update()
        .set({ status: () => "'cancelled'" })
        .where('id=:id', parameters)
        .setParameters(parameters)
        .execute()
    ).raw as EmailDelivery[];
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
  async deferDelivery(
    [id, nextAttemptAt]: [id: string, nextAttemptAt: Date],
    context?: TransactionContext,
  ) {
    const parameters = { id, nextAttemptAt };
    return (
      await (context ?? this.repository.manager)
        .getRepository(EmailDelivery)
        .createQueryBuilder()
        .update()
        .set({ next_attempt_at: () => ':nextAttemptAt', deferred: () => 'true' })
        .where('id=:id', parameters)
        .setParameters(parameters)
        .execute()
    ).raw as EmailDelivery[];
  }
  async claimDelivery([id]: [id: string], context?: TransactionContext) {
    const parameters = { id };
    return (
      await (context ?? this.repository.manager)
        .getRepository(EmailDelivery)
        .createQueryBuilder()
        .update()
        .set({ status: () => "'processing'", claimed_at: () => 'now()' })
        .where('id=:id', parameters)
        .setParameters(parameters)
        .execute()
    ).raw as EmailDelivery[];
  }
  async markSent([id]: [id: string], context?: TransactionContext) {
    const parameters = { id };
    return (
      await (context ?? this.repository.manager)
        .getRepository(EmailDelivery)
        .createQueryBuilder()
        .update()
        .set({ status: () => "'sent'", claimed_at: () => 'NULL' })
        .where('id=:id', parameters)
        .setParameters(parameters)
        .execute()
    ).raw as EmailDelivery[];
  }
  async recordFailure(
    [id, attempts, status, nextAttemptAt]: [
      id: string,
      attempts: number,
      status: string,
      nextAttemptAt: Date,
    ],
    context?: TransactionContext,
  ) {
    const parameters = { id, attempts, status, nextAttemptAt };
    return (
      await (context ?? this.repository.manager)
        .getRepository(EmailDelivery)
        .createQueryBuilder()
        .update()
        .set({
          attempts: () => ':attempts',
          status: () => ':status',
          next_attempt_at: () => ':nextAttemptAt',
          claimed_at: () => 'NULL',
        })
        .where('id=:id', parameters)
        .setParameters(parameters)
        .execute()
    ).raw as EmailDelivery[];
  }
}
