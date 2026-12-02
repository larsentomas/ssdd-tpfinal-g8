import { Column, Entity, JoinColumn, ManyToOne, PrimaryColumn, Unique } from 'typeorm';
import { User } from '../../auth/entities/user.entity';
import { Notification } from './notification.entity';

@Unique(['user_id', 'notification_id'])
@Entity('email_deliveries')
export class EmailDelivery {
  @PrimaryColumn({ type: 'uuid' }) id!: string;
  @Column({ type: 'uuid' }) user_id!: string;
  @Column({ type: 'uuid' }) notification_id!: string;
  @Column({ type: 'text', default: 'pending' }) status!: string;
  @Column({ type: 'integer', default: 0 }) attempts!: number;
  @Column({ type: 'timestamptz', default: () => 'now()' }) next_attempt_at!: Date;
  @Column({ type: 'boolean', default: false }) deferred!: boolean;
  @Column({ type: 'timestamptz', nullable: true }) claimed_at!: Date | null;

  @ManyToOne(() => User, { nullable: false, cascade: false, onDelete: 'NO ACTION' })
  @JoinColumn({ name: 'user_id' })
  owner?: User;

  @ManyToOne(() => Notification, { nullable: false, cascade: false, onDelete: 'CASCADE' })
  @JoinColumn({ name: 'notification_id' })
  notification?: Notification;
}
