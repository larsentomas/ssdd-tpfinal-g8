import {
  DeviceState,
  evaluate,
  mergeSignal,
  quietUntil,
  Rule,
  RuleState,
} from './notification-engine';
import { validatePushEndpoint } from './push/push.transport';
const rules: Rule[] = (['low_battery', 'offline', 'back_online'] as const).map((type) => ({
  type,
  enabled: true,
  push: false,
  threshold: 20,
  delay_seconds: 30,
  cooldown_seconds: 300,
}));
describe('notification incidents', () => {
  test('low battery emits once until hysteresis recovery and cooldown', () => {
    const s: RuleState = {},
      d: DeviceState = { battery: { value: 20, ts: 1 } };
    expect(evaluate(d, s, rules, 0)).toEqual(['low_battery']);
    expect(evaluate(d, s, rules, 400000)).toEqual([]);
    d.battery!.value = 25;
    evaluate(d, s, rules, 400001);
    d.battery!.value = 19;
    expect(evaluate(d, s, rules, 400002)).toEqual([]);
    d.battery!.value = 26;
    evaluate(d, s, rules, 400003);
    d.battery!.value = 19;
    expect(evaluate(d, s, rules, 400004)).toEqual(['low_battery']);
  });
  test('brief disconnect does not produce offline or back-online', () => {
    const s: RuleState = {};
    expect(evaluate({ unit: { value: false, ts: 0 } }, s, rules, 0)).toEqual([]);
    expect(
      evaluate({ unit: { value: true, ts: 10 }, collar: { value: true, ts: 10 } }, s, rules, 10000),
    ).toEqual([]);
  });
  test('confirmed incident requires fresh collar recovery', () => {
    const s: RuleState = {};
    evaluate({ unit: { value: false, ts: 0 } }, s, rules, 0);
    expect(evaluate({ unit: { value: false, ts: 0 } }, s, rules, 30000)).toEqual(['offline']);
    expect(
      evaluate({ unit: { value: true, ts: 40 }, collar: { value: true, ts: 10 } }, s, rules, 40000),
    ).toEqual([]);
    expect(
      evaluate({ unit: { value: true, ts: 40 }, collar: { value: true, ts: 41 } }, s, rules, 41000),
    ).toEqual(['back_online']);
  });
  test('invalid, missing and old signals do not corrupt state', () => {
    const d: DeviceState = {};
    mergeSignal(d, 'battery', 20, 100);
    mergeSignal(d, 'battery', 255, 200);
    mergeSignal(d, 'battery', 10, 90);
    mergeSignal(d, 'collar', undefined, 200);
    expect(d).toEqual({ battery: { value: 20, ts: 100 } });
  });
  test('disabled rules produce no notification', () =>
    expect(
      evaluate(
        { battery: { value: 5, ts: 1 } },
        {},
        rules.map((r) => ({ ...r, enabled: false })),
        0,
      ),
    ).toEqual([]));
});
describe('quiet hours', () => {
  const settings = {
    timezone: 'America/Argentina/Buenos_Aires',
    quiet: { enabled: true, start: '22:00', end: '08:00' },
  };
  test('crosses midnight in local timezone', () =>
    expect(quietUntil(settings, new Date('2026-11-23T02:00:00Z'))?.toISOString()).toBe(
      '2026-11-23T11:00:00.000Z',
    ));
  test('end boundary is not quiet', () =>
    expect(quietUntil(settings, new Date('2026-11-23T11:00:00Z'))).toBeNull());
  test('DST follows timezone rules', () =>
    expect(
      quietUntil(
        { ...settings, timezone: 'America/New_York' },
        new Date('2026-03-08T06:30:00Z'),
      )?.toISOString(),
    ).toBe('2026-03-08T12:00:00.000Z'));
});
describe('push endpoint validation', () => {
  test.each([
    'http://fcm.googleapis.com/a',
    'https://localhost/a',
    'https://fcm.googleapis.com.evil.test/a',
    'https://user:pass@fcm.googleapis.com/a',
  ])('rejects %s', (url) => expect(() => validatePushEndpoint(url)).toThrow());
  test('allows supported provider', () =>
    expect(() =>
      validatePushEndpoint('https://fcm.googleapis.com/fcm/send/example'),
    ).not.toThrow());
});
