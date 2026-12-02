import { Column, Entity, JoinColumn, ManyToOne, PrimaryColumn, Unique } from 'typeorm';
import { User } from '../../auth/entities/user.entity';
import { Notification } from './notification.entity';
import { PushSubscription } from './push-subscription.entity';

@Unique(['subscription_id', 'notification_id'])
@Entity('push_deliveries')
export class PushDelivery {
  @PrimaryColumn({ type: 'uuid' }) id!: string;
  @Column({ type: 'uuid' }) user_id!: string;
  @Column({ type: 'uuid' }) subscription_id!: string;
  @Column({ type: 'uuid' }) notification_id!: string;
  @Column({ type: 'text', default: 'pending' }) status!: string;
  @Column({ type: 'integer', default: 0 }) attempts!: number;
  @Column({ type: 'timestamptz', default: () => 'now()' }) next_attempt_at!: Date;
  @Column({ type: 'boolean', default: false }) deferred!: boolean;
  @Column({ type: 'text', nullable: true }) delivery_tag!: string | null;

  @ManyToOne(() => User, { nullable: false, cascade: false, onDelete: 'NO ACTION' })
  @JoinColumn({ name: 'user_id' })
  owner?: User;

  @ManyToOne(() => PushSubscription, { nullable: false, cascade: false, onDelete: 'CASCADE' })
  @JoinColumn({ name: 'subscription_id' })
  subscription?: PushSubscription;

  @ManyToOne(() => Notification, { nullable: false, cascade: false, onDelete: 'CASCADE' })
  @JoinColumn({ name: 'notification_id' })
  notification?: Notification;
}
