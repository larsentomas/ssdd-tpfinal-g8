import { Column, Entity, JoinColumn, ManyToOne, PrimaryColumn } from 'typeorm';
import { Pet } from '../../pets/entities/pet.entity';
import { RuleType } from '../notification-engine';

@Entity('notification_rules')
export class NotificationRule {
  @PrimaryColumn({ type: 'uuid' }) pet_id!: string;
  @PrimaryColumn({ type: 'text' }) type!: RuleType;
  @Column({ type: 'boolean', default: true }) enabled!: boolean;
  @Column({ type: 'boolean', default: false }) push!: boolean;
  @Column({ type: 'boolean', default: false }) email!: boolean;
  @Column({ type: 'integer', default: 20 }) threshold!: number;
  @Column({ type: 'integer', default: 30 }) delay_seconds!: number;
  @Column({ type: 'integer', default: 300 }) cooldown_seconds!: number;

  @ManyToOne(() => Pet, { nullable: false, cascade: false, onDelete: 'CASCADE' })
  @JoinColumn({ name: 'pet_id' })
  pet?: Pet;
}
