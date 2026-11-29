import { Injectable, Logger, OnApplicationBootstrap, OnModuleDestroy } from '@nestjs/common';
import * as webpush from 'web-push';
import { DatabaseService } from './database.service';
import { quietUntil } from './notification-engine';
import { fail } from './common';
export function pushFailureDiagnostic(error: unknown): string {
  const e = error as { statusCode?: unknown; code?: unknown } | null;
  if (typeof e?.statusCode === 'number' && Number.isInteger(e.statusCode))
    return `HTTP ${e.statusCode}`;
  const networkCodes = [
    'ENOTFOUND',
    'EAI_AGAIN',
    'ECONNREFUSED',
    'ECONNRESET',
    'ETIMEDOUT',
    'EACCES',
    'ENETUNREACH',
    'EHOSTUNREACH',
    'CERT_HAS_EXPIRED',
    'UNABLE_TO_VERIFY_LEAF_SIGNATURE',
    'DEPTH_ZERO_SELF_SIGNED_CERT',
  ];
  if (typeof e?.code === 'string' && networkCodes.includes(e.code)) return e.code;
  // Provider messages, bodies and endpoints can contain subscription secrets.
  return 'No HTTP/network code; check VAPID configuration and local validation';
}
export function validatePushEndpoint(endpoint: string) {
  const url = new URL(endpoint);
  const hosts = (
    process.env.PUSH_ALLOWED_HOSTS ??
    'fcm.googleapis.com,updates.push.services.mozilla.com,web.push.apple.com'
  )
    .split(',')
    .map((s) => s.trim());
  if (
    url.protocol !== 'https:' ||
    url.username ||
    url.password ||
    (url.port && url.port !== '443') ||
    !hosts.includes(url.hostname)
  )
    fail(400, 'INVALID_PUSH_ENDPOINT', 'Push provider is not allowed.');
}
@Injectable()
export class PushTransport {
  async send(sub: { endpoint: string; keys: { p256dh: string; auth: string } }, payload: unknown) {
    validatePushEndpoint(sub.endpoint);
    await webpush.sendNotification(sub, JSON.stringify(payload), {
      TTL: 3600,
      timeout: 10000,
      vapidDetails: {
        subject: process.env.VAPID_SUBJECT!,
        publicKey: process.env.VAPID_PUBLIC_KEY!,
        privateKey: process.env.VAPID_PRIVATE_KEY!,
      },
    });
  }
}
@Injectable()
export class PushWorker implements OnApplicationBootstrap, OnModuleDestroy {
  private timer?: NodeJS.Timeout;
  private running?: Promise<void>;
  private log = new Logger(PushWorker.name);
  constructor(
    private db: DatabaseService,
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
    const subscriptions = await this.db.query(
      "SELECT DISTINCT subscription_id FROM push_deliveries WHERE status='pending' AND next_attempt_at<=now() LIMIT 100",
    );
    for (const { subscription_id } of subscriptions)
      await this.db.source.transaction(async (m) => {
        const [sub] = await m.query(
          'SELECT * FROM push_subscriptions WHERE id=$1 FOR UPDATE SKIP LOCKED',
          [subscription_id],
        );
        if (!sub) return;
        await m.query(
          `UPDATE push_deliveries d SET status='cancelled' FROM notifications n WHERE d.notification_id=n.id AND d.subscription_id=$1 AND d.status='pending' AND NOT EXISTS (SELECT 1 FROM notification_rules r JOIN pets p ON p.id=r.pet_id WHERE r.pet_id=n.pet_id AND r.type=n.type AND r.enabled AND r.push AND p.device_id=n.device_id)`,
          [sub.id],
        );
        const [settings] = await m.query('SELECT * FROM notification_settings WHERE user_id=$1', [
          sub.user_id,
        ]);
        const until = quietUntil(settings);
        if (until) {
          await m.query(
            "UPDATE push_deliveries SET next_attempt_at=$2,deferred=true WHERE subscription_id=$1 AND status='pending'",
            [sub.id, until],
          );
          return;
        }
        const pending = await m.query(
          "SELECT d.*,n.message FROM push_deliveries d JOIN notifications n ON n.id=d.notification_id WHERE d.subscription_id=$1 AND d.status='pending' AND d.next_attempt_at<=now() ORDER BY d.next_attempt_at,d.id FOR UPDATE OF d",
          [sub.id],
        );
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
        await m.query('UPDATE push_deliveries SET delivery_tag=$2 WHERE id=ANY($1::uuid[])', [
          ids,
          tag,
        ]);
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
          await m.query("UPDATE push_deliveries SET status='sent' WHERE id=ANY($1::uuid[])", [ids]);
        } catch (e: any) {
          if (e.statusCode === 404 || e.statusCode === 410) {
            await m.query('DELETE FROM push_subscriptions WHERE id=$1', [sub.id]);
            return;
          }
          const attempts = Math.max(...batch.map((d: any) => d.attempts)) + 1;
          const permanent =
            e.statusCode && e.statusCode >= 400 && e.statusCode < 500 && e.statusCode !== 429;
          await m.query(
            'UPDATE push_deliveries SET attempts=$2,status=$3,next_attempt_at=$4 WHERE id=ANY($1::uuid[])',
            [
              ids,
              attempts,
              permanent || attempts >= 5 ? 'failed' : 'pending',
              new Date(Date.now() + Math.min(3600, 30 * 2 ** attempts) * 1000),
            ],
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
