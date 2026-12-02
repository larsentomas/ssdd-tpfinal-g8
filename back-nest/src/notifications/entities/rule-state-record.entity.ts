import { Column, Entity, JoinColumn, ManyToOne, PrimaryColumn } from 'typeorm';
import { Pet } from '../../pets/entities/pet.entity';
import { RuleState } from '../notification-engine';

@Entity('rule_states')
export class RuleStateRecord {
  @PrimaryColumn({ type: 'uuid' }) pet_id!: string;
  @Column({ type: 'jsonb', default: () => "'{}'::jsonb" }) state!: RuleState;

  @ManyToOne(() => Pet, { nullable: false, cascade: false, onDelete: 'CASCADE' })
  @JoinColumn({ name: 'pet_id' })
  pet?: Pet;
}
