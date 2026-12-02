import { Column, Entity, JoinColumn, ManyToOne, PrimaryColumn } from 'typeorm';
import { User } from '../../auth/entities/user.entity';
import { Pet } from '../../pets/entities/pet.entity';
import { RuleType } from '../notification-engine';

@Entity('notifications')
export class Notification {
  @PrimaryColumn({ type: 'uuid' }) id!: string;
  @Column({ type: 'uuid' }) user_id!: string;
  @Column({ type: 'uuid', nullable: true }) pet_id!: string | null;
  @Column({ type: 'text' }) pet_name!: string;
  @Column({ type: 'text' }) device_id!: string;
  @Column({ type: 'text' }) type!: RuleType;
  @Column({ type: 'text' }) message!: string;
  @Column({ type: 'jsonb' }) context!: {
    battery?: number;
    unitOnline?: boolean;
    collarOnline?: boolean;
  };
  @Column({ type: 'timestamptz', default: () => 'now()' }) created_at!: Date;
  @Column({ type: 'timestamptz', nullable: true }) read_at!: Date | null;

  @ManyToOne(() => User, { nullable: false, cascade: false, onDelete: 'NO ACTION' })
  @JoinColumn({ name: 'user_id' })
  owner?: User;

  @ManyToOne(() => Pet, { nullable: true, cascade: false, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'pet_id' })
  pet?: Pet | null;
}
