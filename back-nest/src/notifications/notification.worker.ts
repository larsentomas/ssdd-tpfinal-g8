import { Injectable, Logger, OnApplicationBootstrap, OnModuleDestroy } from '@nestjs/common';
import { OvenbirdEvent } from '@ovenbird/node';
import { randomUUID } from 'crypto';
import { TransactionContext, TransactionExecutor } from '../database/transaction.executor';
import { NotificationEventsRepository } from './notification-events.repository';

import { OvenbirdGateway } from '../ovenbird/ovenbird.gateway';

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
    private transactions: TransactionExecutor,
    private repository: NotificationEventsRepository,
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
    await this.transactions.run(async (m) => {
      const inserted = await this.repository.recordEvent([event.id], m);
      if (!inserted.length) return;
      const [pet] = await this.repository.lockPetByDevice([data.deviceId], m);
      if (!pet) return;
      await this.repository.ensureDeviceState([data.deviceId], m);
      const [row] = await this.repository.lockDeviceState([data.deviceId], m);
      const state: DeviceState = row.state;
      if (event.type === 'device.report') {
        const dps = data.dps;
        if (!dps || typeof dps !== 'object' || Array.isArray(dps)) return;
        // A report proves the bridge was online at its event timestamp.
        mergeSignal(state, 'unit', true, ts);
        mergeSignal(state, 'battery', dps.battery_pct, ts);
        mergeSignal(state, 'collar', dps.collar_online, ts);
      } else mergeSignal(state, 'unit', event.type === 'device.online', ts);
      await this.repository.saveDeviceState([data.deviceId, state], m);
      await this.evaluatePet(m, pet, state);
    });
    this.diagnostics.lastEventAt = new Date().toISOString();
    this.diagnostics.mode = 'connected';
  }
  private async evaluatePet(m: TransactionContext, pet: any, device: DeviceState) {
    await this.repository.ensureRuleState([pet.id], m);
    const [row] = await this.repository.lockRuleState([pet.id], m);
    const state: RuleState = row.state,
      rules: Rule[] = await this.repository.rules([pet.id], m);
    for (const type of evaluate(device, state, rules, Date.now())) {
      const id = randomUUID(),
        message = {
          low_battery: `${pet.name}: batería baja (${device.battery?.value}%).`,
          offline: `${pet.name}: conexión perdida.`,
          back_online: `${pet.name}: conexión recuperada.`,
        }[type];
      await this.repository.insertNotification(
        [
          id,
          pet.user_id,
          pet.id,
          pet.name,
          pet.device_id,
          type,
          message,
          {
            battery: device.battery?.value,
            unitOnline: device.unit?.value,
            collarOnline: device.collar?.value,
          },
        ],
        m,
      );
      if (rules.find((r) => r.type === type)?.push) {
        const [settings] = await this.repository.settings([pet.user_id], m);
        const until = quietUntil(settings);
        for (const sub of await this.repository.subscriptions([pet.user_id], m))
          await this.repository.enqueuePush(
            [randomUUID(), pet.user_id, sub.id, id, until ?? new Date(), !!until],
            m,
          );
      }
      if (rules.find((r) => r.type === type)?.email) {
        const [settings] = await this.repository.settings([pet.user_id], m);
        const until = quietUntil(settings);
        await this.repository.enqueueEmail(
          [randomUUID(), pet.user_id, id, until ?? new Date(), !!until],
          m,
        );
      }
    }
    await this.repository.saveRuleState([pet.id, state], m);
  }
  async evaluateAll() {
    for (const p of await this.repository.linkedPets([]))
      await this.transactions.run(async (m) => {
        const [pet] = await this.repository.lockPet([p.id], m);
        if (!pet?.device_id) return;
        const [device] = await this.repository.deviceState([pet.device_id], m);
        if (device) await this.evaluatePet(m, pet, device.state);
      });
  }
  async reconcile() {
    for (const pet of await this.repository.linkedPets([])) {
      const status = await this.ob.status(pet.device_id);
      await this.transactions.run(async (m) => {
        const [current] = await this.repository.lockLinkedPet([pet.id, pet.device_id], m);
        if (!current) return;
        await this.repository.ensureDeviceState([pet.device_id], m);
        const [row] = await this.repository.lockDeviceState([pet.device_id], m);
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
        await this.repository.saveDeviceState([pet.device_id, state], m);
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
