import { Column, Entity, JoinColumn, ManyToOne, PrimaryColumn } from 'typeorm';
import { User } from '../../auth/entities/user.entity';

@Entity('notification_settings')
export class NotificationSettings {
  @PrimaryColumn({ type: 'uuid' }) user_id!: string;
  @Column({ type: 'text', default: 'America/Argentina/Buenos_Aires' }) timezone!: string;
  @Column({
    type: 'jsonb',
    default: () => `' {"enabled":false,"start":"22:00","end":"08:00"}'::jsonb`,
  })
  quiet!: { enabled: boolean; start: string; end: string };

  @ManyToOne(() => User, { nullable: false, cascade: false, onDelete: 'NO ACTION' })
  @JoinColumn({ name: 'user_id' })
  user?: User;
}
