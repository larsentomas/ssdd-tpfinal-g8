import { Injectable, Logger, OnApplicationBootstrap, OnModuleDestroy } from '@nestjs/common';
import { TransactionExecutor } from '../../database/transaction.executor';
import { EmailDeliveriesRepository } from './email-deliveries.repository';
import { configured, emailFailureDiagnostic, EmailTransport } from './email.transport';

import { quietUntil } from '../notification-engine';

@Injectable()
export class EmailWorker implements OnApplicationBootstrap, OnModuleDestroy {
  private timer?: NodeJS.Timeout;
  private running?: Promise<void>;
  private readonly log = new Logger(EmailWorker.name);

  constructor(
    private transactions: TransactionExecutor,
    private repository: EmailDeliveriesRepository,
    private transport: EmailTransport,
  ) {}

  onApplicationBootstrap() {
    this.timer = setInterval(() => {
      if (!this.running)
        this.running = this.deliver()
          .catch(() => this.log.warn('Email worker failed; pending deliveries retained.'))
          .finally(() => (this.running = undefined));
    }, 15000);
  }

  async deliver() {
    if (!configured()) return;
    await this.repository.recoverClaims([]);
    const pending = await this.repository.dueDeliveries([]);
    for (const { id } of pending) {
      await this.transactions.run(async (m) => {
        const [delivery] = await this.repository.lockDelivery([id], m);
        if (!delivery) return;
        const [rule] = await this.repository.deliveryRule(
          [delivery.notification_id, delivery.type],
          m,
        );
        if (!rule?.enabled || !rule.email || !rule.device_id) {
          await this.repository.cancelDelivery([id], m);
          return;
        }
        const [settings] = await this.repository.settings([delivery.user_id], m);
        const until = quietUntil(settings);
        if (until) {
          await this.repository.deferDelivery([id, until], m);
          return;
        }
        await this.repository.claimDelivery([id], m);
        try {
          const petName = delivery.pet_name.replace(/[\r\n]/g, ' ');
          const subject = `Huella: ${petName} â€” ${
            delivery.type === 'offline'
              ? 'sin conexiÃ³n'
              : delivery.type === 'back_online'
                ? 'conexiÃ³n recuperada'
                : 'baterÃ­a baja'
          }`;
          await this.transport.send(delivery.email, subject, delivery.message);
          await this.repository.markSent([id], m);
        } catch (error) {
          const attempts = delivery.attempts + 1;
          const responseCode = (error as { responseCode?: unknown } | null)?.responseCode;
          const permanent =
            typeof responseCode === 'number' && responseCode >= 500 && responseCode < 600;
          await this.repository.recordFailure(
            [
              id,
              attempts,
              permanent || attempts >= 5 ? 'failed' : 'pending',
              new Date(Date.now() + Math.min(3600, 30 * 2 ** attempts) * 1000),
            ],
            m,
          );
          this.log.warn(
            `Email delivery failed (${emailFailureDiagnostic(error)}); attempt ${attempts}/5; ${
              permanent || attempts >= 5 ? 'marked failed' : 'retry scheduled'
            }.`,
          );
        }
      });
    }
  }

  async onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
    await this.running;
  }
}
