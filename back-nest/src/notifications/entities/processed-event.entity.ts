import { Column, Entity, PrimaryColumn } from 'typeorm';

@Entity('processed_events')
export class ProcessedEvent {
  @PrimaryColumn({ type: 'text' }) id!: string;
  @Column({ type: 'timestamptz', default: () => 'now()' }) received_at!: Date;
}
