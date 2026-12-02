import { Injectable, Logger, OnApplicationBootstrap, OnModuleDestroy } from '@nestjs/common';
import * as nodemailer from 'nodemailer';
import { DatabaseService } from './database.service';
import { quietUntil } from './notification-engine';

function configured() {
  return !!process.env.MAIL_HOST;
}

export function emailFailureDiagnostic(error: unknown): string {
  const e = error as { responseCode?: unknown; code?: unknown } | null;
  if (typeof e?.responseCode === 'number' && Number.isInteger(e.responseCode))
    return `SMTP ${e.responseCode}`;
  if (typeof e?.code === 'string' && /^[A-Z0-9_]{1,40}$/.test(e.code)) return e.code;
  return 'Unknown SMTP error; check mail configuration';
}

function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, (char) => {
    const entities: Record<string, string> = {
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;',
    };
    return entities[char];
  });
}

@Injectable()
export class EmailTransport {
  async send(to: string, subject: string, text: string) {
    if (!configured()) throw new Error('Email transport is not configured');
    const port = Number(process.env.MAIL_PORT);
    const transport = nodemailer.createTransport({
      host: process.env.MAIL_HOST,
      port,
      secure: port === 465,
      requireTLS: port !== 465,
      auth: { user: process.env.MAIL_USER, pass: process.env.MAIL_PASSWORD },
    });
    await transport.sendMail({
      from: process.env.MAIL_FROM,
      to,
      subject,
      text,
      html: `<p>${escapeHtml(text)}</p>`,
    });
  }
}

@Injectable()
export class EmailWorker implements OnApplicationBootstrap, OnModuleDestroy {
  private timer?: NodeJS.Timeout;
  private running?: Promise<void>;
  private readonly log = new Logger(EmailWorker.name);

  constructor(
    private db: DatabaseService,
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
    await this.db.query(
      "UPDATE email_deliveries SET status='pending',claimed_at=NULL WHERE status='processing' AND claimed_at < now() - interval '5 minutes'",
    );
    const pending = await this.db.query(
      "SELECT id FROM email_deliveries WHERE status='pending' AND next_attempt_at<=now() ORDER BY next_attempt_at,id LIMIT 100",
    );
    for (const { id } of pending) {
      await this.db.source.transaction(async (m) => {
        const [delivery] = await m.query(
          "SELECT d.*,n.message,n.pet_name,n.type,u.email FROM email_deliveries d JOIN notifications n ON n.id=d.notification_id JOIN users u ON u.id=d.user_id WHERE d.id=$1 AND d.status='pending' AND d.next_attempt_at<=now() FOR UPDATE OF d SKIP LOCKED",
          [id],
        );
        if (!delivery) return;
        const [rule] = await m.query(
          'SELECT r.enabled,r.email,p.device_id FROM notification_rules r JOIN pets p ON p.id=r.pet_id WHERE p.id=(SELECT pet_id FROM notifications WHERE id=$1) AND r.type=$2',
          [delivery.notification_id, delivery.type],
        );
        if (!rule?.enabled || !rule.email || !rule.device_id) {
          await m.query("UPDATE email_deliveries SET status='cancelled' WHERE id=$1", [id]);
          return;
        }
        const [settings] = await m.query('SELECT * FROM notification_settings WHERE user_id=$1', [
          delivery.user_id,
        ]);
        const until = quietUntil(settings);
        if (until) {
          await m.query(
            'UPDATE email_deliveries SET next_attempt_at=$2,deferred=true WHERE id=$1',
            [id, until],
          );
          return;
        }
        await m.query(
          "UPDATE email_deliveries SET status='processing',claimed_at=now() WHERE id=$1",
          [id],
        );
        try {
          const petName = delivery.pet_name.replace(/[\r\n]/g, ' ');
          const subject = `Huella: ${petName} — ${
            delivery.type === 'offline'
              ? 'sin conexión'
              : delivery.type === 'back_online'
                ? 'conexión recuperada'
                : 'batería baja'
          }`;
          await this.transport.send(delivery.email, subject, delivery.message);
          await m.query("UPDATE email_deliveries SET status='sent',claimed_at=NULL WHERE id=$1", [
            id,
          ]);
        } catch (error) {
          const attempts = delivery.attempts + 1;
          const responseCode = (error as { responseCode?: unknown } | null)?.responseCode;
          const permanent =
            typeof responseCode === 'number' && responseCode >= 500 && responseCode < 600;
          await m.query(
            'UPDATE email_deliveries SET attempts=$2,status=$3,next_attempt_at=$4,claimed_at=NULL WHERE id=$1',
            [
              id,
              attempts,
              permanent || attempts >= 5 ? 'failed' : 'pending',
              new Date(Date.now() + Math.min(3600, 30 * 2 ** attempts) * 1000),
            ],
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
