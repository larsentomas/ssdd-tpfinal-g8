import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Injectable,
  Module,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import { ApiExtension } from '@nestjs/swagger';
import { IANAZone } from 'luxon';
import { randomUUID } from 'crypto';
import { DatabaseService } from './database.service';
import { PetsModule, PetsService } from './pets';
import { FeedDto, RuleDto, SettingsDto, SubscriptionDto } from './dtos';
import { fail, pageView } from './common';
import { NotificationWorker } from './notification-worker';
import { PushTransport, PushWorker, validatePushEndpoint } from './push';
import { EmailWorker, EmailTransport } from './email';
function ruleView(r: any) {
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
    private db: DatabaseService,
    private pets: PetsService,
  ) {}
  async settings(userId: string) {
    const [s] = await this.db.query(
      'SELECT timezone,quiet FROM notification_settings WHERE user_id=$1',
      [userId],
    );
    return s;
  }
  async updateSettings(userId: string, d: SettingsDto) {
    if (d.timezone !== undefined && (d.timezone === null || !IANAZone.isValidZone(d.timezone)))
      fail(400, 'INVALID_TIMEZONE', 'Use a valid IANA timezone.');
    if (d.quiet === null || (d.quiet?.enabled && d.quiet.start === d.quiet.end))
      fail(400, 'INVALID_QUIET_HOURS', 'Quiet hours must have distinct start and end.');
    await this.db.query(
      'UPDATE notification_settings SET timezone=COALESCE($2,timezone),quiet=COALESCE($3::jsonb,quiet) WHERE user_id=$1',
      [userId, d.timezone ?? null, d.quiet ? JSON.stringify(d.quiet) : null],
    );
    // Reevaluate deferred work immediately after a preference change.
    await this.db.query(
      "UPDATE push_deliveries SET next_attempt_at=now() WHERE user_id=$1 AND status='pending' AND deferred",
      [userId],
    );
    await this.db.query(
      "UPDATE email_deliveries SET next_attempt_at=now() WHERE user_id=$1 AND status='pending' AND deferred",
      [userId],
    );
    return this.settings(userId);
  }
  async rules(userId: string, petId: string) {
    await this.pets.owned(userId, petId);
    return (
      await this.db.query('SELECT * FROM notification_rules WHERE pet_id=$1 ORDER BY type', [petId])
    ).map(ruleView);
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
    const [r] = await this.db.query(
      'UPDATE notification_rules SET enabled=COALESCE($3,enabled),push=COALESCE($4,push),threshold=COALESCE($5,threshold),delay_seconds=COALESCE($6,delay_seconds),cooldown_seconds=COALESCE($7,cooldown_seconds),email=COALESCE($8,email) WHERE pet_id=$1 AND type=$2 RETURNING *',
      [
        petId,
        type,
        d.enabled ?? null,
        d.push ?? null,
        d.threshold ?? null,
        d.delaySeconds ?? null,
        d.cooldownSeconds ?? null,
        d.email ?? null,
      ],
    );
    if (!r) fail(404, 'RULE_NOT_FOUND', 'Rule not found.');
    if (!r.enabled || !r.email)
      await this.db.query(
        "UPDATE email_deliveries SET status='cancelled' WHERE status IN ('pending','processing') AND notification_id IN (SELECT id FROM notifications WHERE pet_id=$1 AND type=$2)",
        [petId, type],
      );
    return ruleView(r);
  }
  async feed(userId: string, q: FeedDto) {
    if (q.petId) await this.pets.owned(userId, q.petId);
    const args = [userId, q.petId ?? null, q.type ?? null, q.unread ?? null];
    const where =
      "user_id=$1 AND ($2::uuid IS NULL OR pet_id=$2) AND ($3::text IS NULL OR type=$3) AND ($4::text IS NULL OR (read_at IS NULL)=($4='true'))";
    const [{ total }] = await this.db.query(
      `SELECT count(*)::int total FROM notifications WHERE ${where}`,
      args,
    );
    const data = await this.db.query(
      `SELECT id,pet_id AS "petId",pet_name AS "petName",device_id AS "deviceId",type,message,context,created_at AS "createdAt",read_at AS "readAt" FROM notifications WHERE ${where} ORDER BY created_at DESC,id LIMIT $5 OFFSET $6`,
      [...args, q.limit, (q.page - 1) * q.limit],
    );
    return pageView(data, q.page, q.limit, total);
  }
  async read(userId: string, id: string) {
    const [n] = await this.db.query(
      'UPDATE notifications SET read_at=COALESCE(read_at,now()) WHERE id=$1 AND user_id=$2 RETURNING id,read_at AS "readAt"',
      [id, userId],
    );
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
      const [s] = await this.db.query(
        'INSERT INTO push_subscriptions(id,user_id,endpoint,keys) VALUES($1,$2,$3,$4) ON CONFLICT(endpoint) DO UPDATE SET keys=EXCLUDED.keys WHERE push_subscriptions.user_id=EXCLUDED.user_id RETURNING id',
        [randomUUID(), userId, d.endpoint, JSON.stringify(d.keys)],
      );
      if (!s)
        fail(409, 'SUBSCRIPTION_IN_USE', 'Unsubscribe the previous account on this browser first.');
      return s;
    } catch (e: any) {
      if (e.code === '23505') fail(409, 'SUBSCRIPTION_IN_USE', 'Subscription already registered.');
      throw e;
    }
  }
  async unsubscribe(userId: string, id: string) {
    await this.db.query('DELETE FROM push_subscriptions WHERE id=$1 AND user_id=$2', [id, userId]);
  }
}
@ApiExtension('x-variant', 'notifications')
@Controller()
export class NotificationsController {
  constructor(
    private n: NotificationsService,
    private worker: NotificationWorker,
    private db: DatabaseService,
  ) {}
  @Get('notification-settings') settings(@Req() r: any) {
    return this.n.settings(r.user.id);
  }
  @Patch('notification-settings') updateSettings(@Req() r: any, @Body() d: SettingsDto) {
    return this.n.updateSettings(r.user.id, d);
  }
  @Get('pets/:petId/notification-rules') rules(
    @Req() r: any,
    @Param('petId', ParseUUIDPipe) id: string,
  ) {
    return this.n.rules(r.user.id, id);
  }
  @Patch('pets/:petId/notification-rules/:type') updateRule(
    @Req() r: any,
    @Param('petId', ParseUUIDPipe) id: string,
    @Param('type') type: string,
    @Body() d: RuleDto,
  ) {
    return this.n.updateRule(r.user.id, id, type, d);
  }
  @Get('notifications') feed(@Req() r: any, @Query() q: FeedDto) {
    return this.n.feed(r.user.id, q);
  }
  @Patch('notifications/:id/read') read(@Req() r: any, @Param('id', ParseUUIDPipe) id: string) {
    return this.n.read(r.user.id, id);
  }
  @Get('push/public-key') key() {
    if (!process.env.VAPID_PUBLIC_KEY)
      fail(503, 'PUSH_NOT_CONFIGURED', 'Web Push is not configured.');
    return { publicKey: process.env.VAPID_PUBLIC_KEY };
  }
  @Post('push/subscriptions') subscribe(@Req() r: any, @Body() d: SubscriptionDto) {
    return this.n.subscribe(r.user.id, d);
  }
  @Delete('push/subscriptions/:id') @HttpCode(204) unsubscribe(
    @Req() r: any,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.n.unsubscribe(r.user.id, id);
  }
  @Get('integration-health') async health(@Req() r: any) {
    const [counts] = await this.db.query(
      "SELECT count(*) FILTER(WHERE status='pending')::int pending,count(*) FILTER(WHERE status='failed')::int failed FROM push_deliveries WHERE user_id=$1",
      [r.user.id],
    );
    const [email] = await this.db.query(
      "SELECT count(*) FILTER(WHERE status IN ('pending','processing'))::int pending,count(*) FILTER(WHERE status='failed')::int failed FROM email_deliveries WHERE user_id=$1",
      [r.user.id],
    );
    return { ...this.worker.diagnostics, push: counts, email };
  }
}
@Module({
  imports: [PetsModule],
  controllers: [NotificationsController],
  providers: [
    NotificationsService,
    NotificationWorker,
    PushWorker,
    PushTransport,
    EmailWorker,
    EmailTransport,
  ],
})
export class NotificationsModule {}
