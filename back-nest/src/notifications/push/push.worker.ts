import { Injectable, Logger, OnApplicationBootstrap, OnModuleDestroy } from '@nestjs/common';
import { TransactionExecutor } from '../../database/transaction.executor';
import { PushDeliveriesRepository } from './push-deliveries.repository';
import { pushFailureDiagnostic, PushTransport } from './push.transport';

import { quietUntil } from '../notification-engine';

@Injectable()
export class PushWorker implements OnApplicationBootstrap, OnModuleDestroy {
  private timer?: NodeJS.Timeout;
  private running?: Promise<void>;
  private log = new Logger(PushWorker.name);
  constructor(
    private transactions: TransactionExecutor,
    private repository: PushDeliveriesRepository,
    private transport: PushTransport,
  ) {}
  onApplicationBootstrap() {
    this.timer = setInterval(() => {
      if (!this.running)
        this.running = this.deliver()
          .catch(() => this.log.warn('Push worker failed; pending deliveries retained.'))
          .finally(() => (this.running = undefined));
    }, 15000);
  }
  async deliver() {
    if (!process.env.VAPID_PRIVATE_KEY) return;
    const subscriptions = await this.repository.dueSubscriptions([]);
    for (const { subscription_id } of subscriptions)
      await this.transactions.run(async (m) => {
        const [sub] = await this.repository.lockSubscription([subscription_id], m);
        if (!sub) return;
        await this.repository.cancelInvalidDeliveries([sub.id], m);
        const [settings] = await this.repository.settings([sub.user_id], m);
        const until = quietUntil(settings);
        if (until) {
          await this.repository.deferSubscription([sub.id, until], m);
          return;
        }
        const pending = await this.repository.pendingDeliveries([sub.id], m);
        if (!pending.length) return;
        // Deferred items are a single digest; immediate items retain their own notification.
        const first = pending[0];
        const batch = first.delivery_tag
          ? pending.filter((d: any) => d.delivery_tag === first.delivery_tag)
          : first.deferred
            ? pending.filter((d: any) => d.deferred && !d.delivery_tag)
            : [first];
        const ids = batch.map((d: any) => d.id),
          tag = first.delivery_tag ?? `delivery-${first.id}`;
        await this.repository.tagDeliveries([ids, tag], m);
        try {
          await this.transport.send(
            { endpoint: sub.endpoint, keys: sub.keys },
            {
              title: 'Seguimiento de mascotas',
              body: first.deferred
                ? `${batch.length} avisos pendientes. Consultá el historial.`
                : first.message,
              tag,
              url: '/notifications',
            },
          );
          await this.repository.markSent([ids], m);
        } catch (e: any) {
          if (e.statusCode === 404 || e.statusCode === 410) {
            await this.repository.deleteSubscription([sub.id], m);
            return;
          }
          const attempts = Math.max(...batch.map((d: any) => d.attempts)) + 1;
          const permanent =
            e.statusCode && e.statusCode >= 400 && e.statusCode < 500 && e.statusCode !== 429;
          await this.repository.recordFailure(
            [
              ids,
              attempts,
              permanent || attempts >= 5 ? 'failed' : 'pending',
              new Date(Date.now() + Math.min(3600, 30 * 2 ** attempts) * 1000),
            ],
            m,
          );
          this.log.warn(
            `Push delivery failed (${pushFailureDiagnostic(e)}); attempt ${attempts}/5; ${
              permanent || attempts >= 5 ? 'marked failed' : 'retry scheduled'
            }.`,
          );
        }
      });
  }
  async onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
    await this.running;
  }
}
