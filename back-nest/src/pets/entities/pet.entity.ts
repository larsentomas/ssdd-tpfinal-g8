import { Column, Entity, JoinColumn, ManyToOne, PrimaryColumn } from 'typeorm';
import { User } from '../../auth/entities/user.entity';

@Entity('pets')
export class Pet {
  @PrimaryColumn({ type: 'uuid' }) id!: string;
  @Column({ type: 'uuid' }) user_id!: string;
  @Column({ type: 'text' }) name!: string;
  @Column({ type: 'text' }) species!: string;
  @Column({ type: 'text', nullable: true }) breed!: string | null;
  @Column({ type: 'text', nullable: true }) birth_date!: string | null;
  @Column({ type: 'text', nullable: true }) photo_url!: string | null;
  @Column({ unique: true, type: 'text', nullable: true }) device_id!: string | null;
  @Column({ type: 'timestamptz', default: () => 'now()' }) created_at!: Date;
  @Column({ type: 'timestamptz', default: () => 'now()' }) updated_at!: Date;

  @ManyToOne(() => User, { nullable: false, cascade: false, onDelete: 'NO ACTION' })
  @JoinColumn({ name: 'user_id' })
  owner?: User;
}
