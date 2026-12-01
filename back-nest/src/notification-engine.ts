import { DateTime } from 'luxon';
export type RuleType = 'low_battery' | 'offline' | 'back_online';
export interface Signal<T> {
  value: T;
  ts: number;
}
export interface DeviceState {
  battery?: Signal<number>;
  unit?: Signal<boolean>;
  collar?: Signal<boolean>;
}
export interface RuleState {
  low?: boolean;
  offlineSince?: number;
  offlineConfirmed?: boolean;
  last?: Partial<Record<RuleType, number>>;
}
export interface Rule {
  type: RuleType;
  enabled: boolean;
  push: boolean;
  email?: boolean;
  threshold: number;
  delay_seconds: number;
  cooldown_seconds: number;
}
export function mergeSignal<K extends keyof DeviceState>(
  state: DeviceState,
  key: K,
  value: any,
  ts: number,
) {
  if (!Number.isFinite(ts) || ts > Date.now() + 300000) return;
  if (
    key === 'battery'
      ? typeof value !== 'number' || !Number.isInteger(value) || value < 0 || value > 100
      : typeof value !== 'boolean'
  )
    return;
  if (!state[key] || ts > state[key]!.ts) (state as any)[key] = { value, ts };
}
export function evaluate(
  device: DeviceState,
  state: RuleState,
  rules: Rule[],
  now: number,
): RuleType[] {
  const notices: RuleType[] = [];
  const emit = (type: RuleType) => {
    const rule = rules.find((r) => r.type === type);
    if (!rule?.enabled) return;
    if (state.last?.[type] !== undefined && now - state.last[type]! < rule.cooldown_seconds * 1000)
      return;
    state.last ??= {};
    state.last[type] = now;
    notices.push(type);
  };
  const battery = rules.find((r) => r.type === 'low_battery');
  if (battery && device.battery) {
    if (device.battery.value <= battery.threshold && !state.low) {
      state.low = true;
      emit('low_battery');
    } else if (device.battery.value > battery.threshold + 5) state.low = false;
  }
  const offline = device.unit?.value === false || device.collar?.value === false;
  const recovered =
    device.unit?.value === true &&
    device.collar?.value === true &&
    device.collar.ts >= device.unit.ts;
  if (offline) {
    state.offlineSince ??= now;
    const rule = rules.find((r) => r.type === 'offline');
    if (!state.offlineConfirmed && now - state.offlineSince >= (rule?.delay_seconds ?? 30) * 1000) {
      state.offlineConfirmed = true;
      emit('offline');
    }
  } else if (recovered) {
    if (state.offlineConfirmed) emit('back_online');
    state.offlineConfirmed = false;
    delete state.offlineSince;
  }
  return notices;
}
export function quietUntil(
  settings: { timezone: string; quiet: { enabled: boolean; start: string; end: string } },
  now = new Date(),
): Date | null {
  if (!settings.quiet.enabled) return null;
  const local = DateTime.fromJSDate(now, { zone: settings.timezone });
  const minutes = (v: string) => Number(v.slice(0, 2)) * 60 + Number(v.slice(3));
  const start = minutes(settings.quiet.start),
    end = minutes(settings.quiet.end),
    current = local.hour * 60 + local.minute;
  const inside =
    start < end ? current >= start && current < end : current >= start || current < end;
  if (!inside) return null;
  let finish = local.startOf('day').set({ hour: Math.floor(end / 60), minute: end % 60 });
  if (finish <= local) finish = finish.plus({ days: 1 });
  return finish.toUTC().toJSDate();
}
