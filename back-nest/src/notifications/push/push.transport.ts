import { Injectable } from '@nestjs/common';
import * as webpush from 'web-push';

import { fail } from '../../common/views';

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
