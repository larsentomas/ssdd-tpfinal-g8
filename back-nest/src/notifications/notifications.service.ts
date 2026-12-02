import { Injectable } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { IANAZone } from 'luxon';
import { NotificationRule } from './entities/notification-rule.entity';
import { NotificationsRepository } from './notifications.repository';

import { PetsService } from '../pets/pets.service';

import { FeedDto } from './dto/feed.dto';
import { RuleDto } from './dto/rule.dto';
import { SettingsDto } from './dto/settings.dto';
import { SubscriptionDto } from './dto/subscription.dto';

import { fail, pageView } from '../common/views';

import { validatePushEndpoint } from './push/push.transport';

function ruleView(r: NotificationRule) {
  return {
    type: r.type,
    enabled: r.enabled,
    push: r.push,
    email: r.email,
    threshold: r.threshold,
    delaySeconds: r.delay_seconds,
    cooldownSeconds: r.cooldown_seconds,
  };
}
@Injectable()
export class NotificationsService {
  constructor(
    private repository: NotificationsRepository,
    private pets: PetsService,
  ) {}
  async settings(userId: string) {
    const [s] = await this.repository.settings([userId]);
    return s;
  }
  async updateSettings(userId: string, d: SettingsDto) {
    if (d.timezone !== undefined && (d.timezone === null || !IANAZone.isValidZone(d.timezone)))
      fail(400, 'INVALID_TIMEZONE', 'Use a valid IANA timezone.');
    if (d.quiet === null || (d.quiet?.enabled && d.quiet.start === d.quiet.end))
      fail(400, 'INVALID_QUIET_HOURS', 'Quiet hours must have distinct start and end.');
    await this.repository.updateSettings([userId, d.timezone ?? null, d.quiet ? d.quiet : null]);
    // Reevaluate deferred work immediately after a preference change.
    await this.repository.reschedulePush([userId]);
    await this.repository.rescheduleEmail([userId]);
    return this.settings(userId);
  }
  async rules(userId: string, petId: string) {
    await this.pets.owned(userId, petId);
    return (await this.repository.rules([petId])).map(ruleView);
  }
  async updateRule(userId: string, petId: string, type: string, d: RuleDto) {
    await this.pets.owned(userId, petId);
    if (!['low_battery', 'offline', 'back_online'].includes(type))
      fail(404, 'RULE_NOT_FOUND', 'Rule not found.');
    if (
      (d.threshold !== undefined && type !== 'low_battery') ||
      (d.delaySeconds !== undefined && type !== 'offline')
    )
      fail(400, 'INVALID_RULE_PARAMETER', 'Parameter does not apply to this rule.');
    if (Object.values(d).some((v) => v === null))
      fail(400, 'VALIDATION_ERROR', 'Rule values cannot be null.');
    if (d.push && !process.env.VAPID_PUBLIC_KEY)
      fail(503, 'PUSH_NOT_CONFIGURED', 'Web Push is not configured.');
    if (d.email && !process.env.MAIL_HOST)
      fail(503, 'EMAIL_NOT_CONFIGURED', 'Email delivery is not configured.');
    const [r] = await this.repository.updateRule([
      petId,
      type,
      d.enabled ?? null,
      d.push ?? null,
      d.threshold ?? null,
      d.delaySeconds ?? null,
      d.cooldownSeconds ?? null,
      d.email ?? null,
    ]);
    if (!r) fail(404, 'RULE_NOT_FOUND', 'Rule not found.');
    if (!r.enabled || !r.email) await this.repository.cancelRuleEmail([petId, type]);
    return ruleView(r);
  }
  async feed(userId: string, q: FeedDto) {
    if (q.petId) await this.pets.owned(userId, q.petId);
    const args: [string, string | null, string | null, string | null] = [
      userId,
      q.petId ?? null,
      q.type ?? null,
      q.unread ?? null,
    ];
    const [{ total }] = await this.repository.countFeed(args);
    const data = await this.repository.listFeed([...args, q.limit, (q.page - 1) * q.limit]);
    return pageView(data, q.page, q.limit, total);
  }
  async read(userId: string, id: string) {
    const [n] = await this.repository.markRead([id, userId]);
    if (!n) fail(404, 'NOTIFICATION_NOT_FOUND', 'Notification not found.');
    return n;
  }
  async subscribe(userId: string, d: SubscriptionDto) {
    validatePushEndpoint(d.endpoint);
    if (
      Buffer.from(d.keys.p256dh, 'base64url').length !== 65 ||
      Buffer.from(d.keys.auth, 'base64url').length !== 16
    )
      fail(400, 'INVALID_PUSH_KEYS', 'Invalid subscription keys.');
    try {
      const [s] = await this.repository.subscribe([randomUUID(), userId, d.endpoint, d.keys]);
      if (!s)
        fail(409, 'SUBSCRIPTION_IN_USE', 'Unsubscribe the previous account on this browser first.');
      return s;
    } catch (e: any) {
      if (e.code === '23505') fail(409, 'SUBSCRIPTION_IN_USE', 'Subscription already registered.');
      throw e;
    }
  }
  async unsubscribe(userId: string, id: string) {
    await this.repository.unsubscribe([id, userId]);
  }
  async deliveryHealth(userId: string) {
    const [counts] = await this.repository.pushCounts([userId]);
    const [email] = await this.repository.emailCounts([userId]);
    return { push: counts, email };
  }
}
