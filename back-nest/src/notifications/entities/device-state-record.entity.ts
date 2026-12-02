import { Column, Entity, PrimaryColumn } from 'typeorm';
import { DeviceState } from '../notification-engine';

@Entity('device_states')
export class DeviceStateRecord {
  @PrimaryColumn({ type: 'text' }) device_id!: string;
  @Column({ type: 'jsonb', default: () => "'{}'::jsonb" }) state!: DeviceState;
}
