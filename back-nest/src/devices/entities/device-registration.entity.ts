import { Column, Entity, JoinColumn, ManyToOne, PrimaryColumn } from 'typeorm';
import { User } from '../../auth/entities/user.entity';
import { PairingSession } from './pairing-session.entity';

@Entity('device_registrations')
export class DeviceRegistration {
  @PrimaryColumn({ type: 'text' }) device_id!: string;
  @Column({ type: 'uuid' }) user_id!: string;
  @Column({ type: 'uuid', nullable: true }) session_id!: string | null;
  @Column({ type: 'timestamptz', default: () => 'now()' }) created_at!: Date;

  @ManyToOne(() => User, { nullable: false, cascade: false, onDelete: 'NO ACTION' })
  @JoinColumn({ name: 'user_id' })
  owner?: User;

  @ManyToOne(() => PairingSession, { nullable: true, cascade: false, onDelete: 'NO ACTION' })
  @JoinColumn({ name: 'session_id' })
  session?: PairingSession | null;
}
