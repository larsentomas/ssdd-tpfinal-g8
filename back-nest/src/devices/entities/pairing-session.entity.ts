import { Column, Entity, JoinColumn, ManyToOne, PrimaryColumn } from 'typeorm';
import { User } from '../../auth/entities/user.entity';

@Entity('pairing_sessions')
export class PairingSession {
  @PrimaryColumn({ type: 'uuid' }) id!: string;
  @Column({ type: 'uuid' }) user_id!: string;
  @Column({ type: 'timestamptz' }) started_at!: Date;
  @Column({ type: 'timestamptz' }) expires_at!: Date;
  @Column({ type: 'text' }) status!: string;
  @Column({ type: 'jsonb', default: () => "'[]'::jsonb" }) baseline!: string[];

  @ManyToOne(() => User, { nullable: false, cascade: false, onDelete: 'NO ACTION' })
  @JoinColumn({ name: 'user_id' })
  owner?: User;
}
