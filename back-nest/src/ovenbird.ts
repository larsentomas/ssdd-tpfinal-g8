import { Global, Injectable, Module } from '@nestjs/common';
import { OvenbirdClient, OvenbirdError, OvenbirdEvent } from '@ovenbird/node';
import { fail } from './common';
export interface CloudDevice {
  deviceId: string;
  productId: string;
  name: string;
  online: boolean;
  lastSeenAt: Date | null;
  createdAt: Date;
}
@Injectable()
export class OvenbirdGateway {
  private client?: OvenbirdClient;
  readonly simulated = process.env.OVENBIRD_MODE === 'mock';
  readonly mockDevices: CloudDevice[] = [];
  private listeners = new Set<(event: OvenbirdEvent) => void>();
  constructor() {
    if (!this.simulated)
      this.client = new OvenbirdClient({
        baseUrl: process.env.OVENBIRD_URL!,
        clientId: process.env.OVENBIRD_CLIENT_ID!,
        clientSecret: process.env.OVENBIRD_CLIENT_SECRET!,
        timeoutMs: 5000,
        retries: 2,
      });
  }
  async call<T>(fn: () => Promise<T>): Promise<T> {
    try {
      return await fn();
    } catch (e) {
      if (e instanceof OvenbirdError) {
        if ([404, 422, 429].includes(e.status))
          fail(e.status, `OVENBIRD_${e.status}`, 'Ovenbird rejected the request.');
        fail(502, 'OVENBIRD_ERROR', 'Ovenbird could not complete the request.');
      }
      fail(503, 'OVENBIRD_UNAVAILABLE', 'Ovenbird is unavailable.');
    }
  }
  async devices(): Promise<CloudDevice[]> {
    if (this.simulated) return [...this.mockDevices];
    return this.call(async () => {
      const result: CloudDevice[] = [],
        seen = new Set<string>();
      let cursor: string | undefined;
      do {
        const page = await this.client!.devices.list({ limit: 100, cursor });
        result.push(...page.items);
        cursor = page.nextCursor;
        if (cursor && seen.has(cursor)) throw new Error('Repeated cursor');
        if (cursor) seen.add(cursor);
      } while (cursor);
      return result;
    });
  }
  code(label?: string) {
    return this.simulated
      ? Promise.resolve({
          code: `MOCK-${Math.random().toString(36).slice(2, 8)}`,
          expiresAt: new Date(Date.now() + 600000),
        })
      : this.call(() => this.client!.pairing.createCode({ label }));
  }
  embed(deviceIds: string[], ttlS: number) {
    return this.simulated
      ? Promise.resolve({
          token: 'mock-embed-token-not-valid-in-ovenbird',
          expiresAt: new Date(Date.now() + ttlS * 1000),
        })
      : this.call(() => this.client!.embed.createToken({ deviceIds, ttlS }));
  }
  status(id: string) {
    if (this.simulated) {
      const d = this.mockDevices.find((d) => d.deviceId === id);
      return Promise.resolve({
        deviceId: id,
        online: d?.online ?? false,
        lastSeenAt: d?.lastSeenAt ?? null,
        dps: {} as Record<string, { value: unknown; ts: Date }>,
      });
    }
    return this.call(() => this.client!.devices.status(id));
  }
  subscribe(onEvent: (e: OvenbirdEvent) => void, onError: (e: Error) => void) {
    if (this.simulated) {
      this.listeners.add(onEvent);
      return { close: () => this.listeners.delete(onEvent) };
    }
    return this.client!.events.subscribe({
      types: ['device.report', 'device.online', 'device.offline'],
      onEvent,
      onError,
    });
  }
  // Test-only injection; deliberately not exposed through HTTP.
  emit(event: OvenbirdEvent) {
    if (this.simulated) for (const cb of this.listeners) cb(event);
  }
}
@Global()
@Module({ providers: [OvenbirdGateway], exports: [OvenbirdGateway] })
export class OvenbirdModule {}
