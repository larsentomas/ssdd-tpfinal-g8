import { Column, Entity, PrimaryColumn } from 'typeorm';

@Entity('users')
export class User {
  @PrimaryColumn({ type: 'uuid' }) id!: string;
  @Column({ unique: true, type: 'text' }) email!: string;
  @Column({ type: 'text' }) password_hash!: string;
  @Column({ type: 'text' }) name!: string;
  @Column({ type: 'text', nullable: true }) phone!: string | null;
}
