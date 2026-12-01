import { Injectable, Logger, OnApplicationBootstrap, OnModuleDestroy } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { OvenbirdEvent } from '@ovenbird/node';
import { DatabaseService } from './database.service';
import { OvenbirdGateway } from './ovenbird';
import {
  DeviceState,
  evaluate,
  mergeSignal,
  quietUntil,
  Rule,
  RuleState,
} from './notification-engine';
@Injectable()
export class NotificationWorker implements OnApplicationBootstrap, OnModuleDestroy {
  private log = new Logger(NotificationWorker.name);
  private subscription?: { close: () => void };
  private timer?: NodeJS.Timeout;
  private queue: Promise<void> = Promise.resolve();
  private queued = 0;
  private stopped = false;
  private ticks = 0;
  diagnostics = {
    mode: 'starting',
    lastEventAt: null as string | null,
    lastReconciledAt: null as string | null,
    discarded: 0,
  };
  constructor(
    private db: DatabaseService,
    private ob: OvenbirdGateway,
  ) {}
  onApplicationBootstrap() {
    this.subscription = this.ob.subscribe(
      (e) => this.enqueue(() => this.process(e)),
      () => {
        this.diagnostics.mode = 'degraded';
        this.log.warn('Ovenbird stream unavailable; reconnection is managed by SDK.');
      },
    );
    this.enqueue(() => this.reconcile());
    this.timer = setInterval(
      () =>
        this.enqueue(async () => {
          await this.evaluateAll();
          if (++this.ticks % 4 === 0) await this.reconcile();
        }),
      15000,
    );
  }
  private enqueue(fn: () => Promise<void>) {
    if (this.stopped) return;
    if (this.queued >= 1000) {
      this.diagnostics.discarded++;
      this.diagnostics.mode = 'degraded';
      return;
    }
    this.queued++;
    this.queue = this.queue
      .then(fn)
      .catch(() => {
        this.diagnostics.mode = 'degraded';
        this.log.warn('Event processing failed; state reconciliation will retry.');
      })
      .finally(() => this.queued--);
  }
  async process(event: OvenbirdEvent) {
    if (
      !event ||
      typeof event.id !== 'string' ||
      !event.id ||
      !['device.report', 'device.online', 'device.offline'].includes(event.type)
    ) {
      this.diagnostics.discarded++;
      return;
    }
    const data = event.data as any,
      ts = Date.parse(data?.ts);
    if (typeof data?.deviceId !== 'string' || !Number.isFinite(ts) || ts > Date.now() + 300000) {
      this.diagnostics.discarded++;
      return;
    }
    await this.db.source.transaction(async (m) => {
      const inserted = await m.query(
        'INSERT INTO processed_events(id) VALUES($1) ON CONFLICT DO NOTHING RETURNING id',
        [event.id],
      );
      if (!inserted.length) return;
      const [pet] = await m.query('SELECT * FROM pets WHERE device_id=$1 FOR UPDATE', [
        data.deviceId,
      ]);
      if (!pet) return;
      await m.query('INSERT INTO device_states(device_id) VALUES($1) ON CONFLICT DO NOTHING', [
        data.deviceId,
      ]);
      const [row] = await m.query('SELECT state FROM device_states WHERE device_id=$1 FOR UPDATE', [
        data.deviceId,
      ]);
      const state: DeviceState = row.state;
      if (event.type === 'device.report') {
        const dps = data.dps;
        if (!dps || typeof dps !== 'object' || Array.isArray(dps)) return;
        // A report proves the bridge was online at its event timestamp.
        mergeSignal(state, 'unit', true, ts);
        mergeSignal(state, 'battery', dps.battery_pct, ts);
        mergeSignal(state, 'collar', dps.collar_online, ts);
      } else mergeSignal(state, 'unit', event.type === 'device.online', ts);
      await m.query('UPDATE device_states SET state=$2 WHERE device_id=$1', [
        data.deviceId,
        JSON.stringify(state),
      ]);
      await this.evaluatePet(m, pet, state);
    });
    this.diagnostics.lastEventAt = new Date().toISOString();
    this.diagnostics.mode = 'connected';
  }
  private async evaluatePet(m: any, pet: any, device: DeviceState) {
    await m.query('INSERT INTO rule_states(pet_id) VALUES($1) ON CONFLICT DO NOTHING', [pet.id]);
    const [row] = await m.query('SELECT state FROM rule_states WHERE pet_id=$1 FOR UPDATE', [
      pet.id,
    ]);
    const state: RuleState = row.state,
      rules: Rule[] = await m.query('SELECT * FROM notification_rules WHERE pet_id=$1', [pet.id]);
    for (const type of evaluate(device, state, rules, Date.now())) {
      const id = randomUUID(),
        message = {
          low_battery: `${pet.name}: batería baja (${device.battery?.value}%).`,
          offline: `${pet.name}: conexión perdida.`,
          back_online: `${pet.name}: conexión recuperada.`,
        }[type];
      await m.query(
        'INSERT INTO notifications(id,user_id,pet_id,pet_name,device_id,type,message,context) VALUES($1,$2,$3,$4,$5,$6,$7,$8)',
        [
          id,
          pet.user_id,
          pet.id,
          pet.name,
          pet.device_id,
          type,
          message,
          JSON.stringify({
            battery: device.battery?.value,
            unitOnline: device.unit?.value,
            collarOnline: device.collar?.value,
          }),
        ],
      );
      if (rules.find((r) => r.type === type)?.push) {
        const [settings] = await m.query('SELECT * FROM notification_settings WHERE user_id=$1', [
          pet.user_id,
        ]);
        const until = quietUntil(settings);
        for (const sub of await m.query('SELECT id FROM push_subscriptions WHERE user_id=$1', [
          pet.user_id,
        ]))
          await m.query(
            'INSERT INTO push_deliveries(id,user_id,subscription_id,notification_id,next_attempt_at,deferred) VALUES($1,$2,$3,$4,$5,$6)',
            [randomUUID(), pet.user_id, sub.id, id, until ?? new Date(), !!until],
          );
      }
      if (rules.find((r) => r.type === type)?.email) {
        const [settings] = await m.query('SELECT * FROM notification_settings WHERE user_id=$1', [
          pet.user_id,
        ]);
        const until = quietUntil(settings);
        await m.query(
          'INSERT INTO email_deliveries(id,user_id,notification_id,next_attempt_at,deferred) VALUES($1,$2,$3,$4,$5)',
          [randomUUID(), pet.user_id, id, until ?? new Date(), !!until],
        );
      }
    }
    await m.query('UPDATE rule_states SET state=$2 WHERE pet_id=$1', [
      pet.id,
      JSON.stringify(state),
    ]);
  }
  async evaluateAll() {
    for (const p of await this.db.query('SELECT id FROM pets WHERE device_id IS NOT NULL'))
      await this.db.source.transaction(async (m) => {
        const [pet] = await m.query('SELECT * FROM pets WHERE id=$1 FOR UPDATE', [p.id]);
        if (!pet?.device_id) return;
        const [device] = await m.query('SELECT state FROM device_states WHERE device_id=$1', [
          pet.device_id,
        ]);
        if (device) await this.evaluatePet(m, pet, device.state);
      });
  }
  async reconcile() {
    for (const pet of await this.db.query(
      'SELECT id,device_id FROM pets WHERE device_id IS NOT NULL',
    )) {
      const status = await this.ob.status(pet.device_id);
      await this.db.source.transaction(async (m) => {
        const [current] = await m.query(
          'SELECT * FROM pets WHERE id=$1 AND device_id=$2 FOR UPDATE',
          [pet.id, pet.device_id],
        );
        if (!current) return;
        await m.query('INSERT INTO device_states(device_id) VALUES($1) ON CONFLICT DO NOTHING', [
          pet.device_id,
        ]);
        const [row] = await m.query(
          'SELECT state FROM device_states WHERE device_id=$1 FOR UPDATE',
          [pet.device_id],
        );
        const state: DeviceState = row.state;
        // Preserve transition time when the snapshot merely repeats the known state.
        if (state.unit?.value !== status.online)
          mergeSignal(
            state,
            'unit',
            status.online,
            status.online && status.lastSeenAt ? new Date(status.lastSeenAt).getTime() : Date.now(),
          );
        for (const [dp, key] of [
          ['battery_pct', 'battery'],
          ['collar_online', 'collar'],
        ] as const) {
          const signal = status.dps[dp];
          if (signal) mergeSignal(state, key, signal.value, new Date(signal.ts).getTime());
        }
        await m.query('UPDATE device_states SET state=$2 WHERE device_id=$1', [
          pet.device_id,
          JSON.stringify(state),
        ]);
        await this.evaluatePet(m, current, state);
      });
    }
    this.diagnostics.lastReconciledAt = new Date().toISOString();
    this.diagnostics.mode = this.ob.simulated ? 'mock' : 'connected';
  }
  async onModuleDestroy() {
    this.stopped = true;
    this.subscription?.close();
    if (this.timer) clearInterval(this.timer);
    await this.queue;
  }
}
