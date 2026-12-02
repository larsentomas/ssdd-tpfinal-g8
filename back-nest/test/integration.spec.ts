import { INestApplication, ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import 'reflect-metadata';
import { TransactionExecutor } from '../src/database/transaction.executor';
import { NotificationEventsRepository } from '../src/notifications/notification-events.repository';

import { randomUUID } from 'crypto';
import request from 'supertest';
const integration = process.env.RUN_INTEGRATION === '1' ? describe : describe.skip;
integration('backend with isolated PostgreSQL and mocked Ovenbird', () => {
  let app: INestApplication,
    db: any,
    ob: any,
    worker: any,
    push: any,
    transport: any,
    email: any,
    mailTransport: any;
  let token: string, other: string, petId: string;
  let client = 0;
  const auth = () => ({ Authorization: `Bearer ${token}` });
  beforeAll(async () => {
    Object.assign(process.env, {
      POSTGRES_HOST: '127.0.0.1',
      POSTGRES_PORT: '55438',
      POSTGRES_DB: 'g8_backend_test',
      POSTGRES_USER: 'g8_test',
      POSTGRES_PASSWORD: 'local-test-only',
      JWT_SECRET: 'integration-only-secret-at-least-32-characters',
      OVENBIRD_MODE: 'mock',
      NODE_ENV: 'test',
      MAIL_HOST: 'smtp.test',
      MAIL_PORT: '587',
      MAIL_USER: 'test-user',
      MAIL_PASSWORD: 'test-password',
      MAIL_FROM: 'alerts@example.test',
    });
    const { database } = await import('../src/database/data-source');
    await database.initialize();
    await database.runMigrations();
    await database.destroy();
    const { AppModule } = await import('../src/app.module');
    const { DataSource } = await import('typeorm');
    const { OvenbirdGateway } = await import('../src/ovenbird/ovenbird.gateway');
    const { NotificationWorker } = await import('../src/notifications/notification.worker');
    const { PushWorker } = await import('../src/notifications/push/push.worker');
    const { PushTransport } = await import('../src/notifications/push/push.transport');
    const { EmailWorker } = await import('../src/notifications/email/email.worker');
    const { EmailTransport } = await import('../src/notifications/email/email.transport');
    const { ProblemFilter } = await import('../src/common/problem.filter');
    app = await NestFactory.create(AppModule, { logger: false });
    app.setGlobalPrefix('api/v1', { exclude: ['health'] });
    app.useGlobalPipes(
      new ValidationPipe({ whitelist: true, forbidNonWhitelisted: false, transform: true }),
    );
    app.useGlobalFilters(new ProblemFilter());
    app.getHttpAdapter().getInstance().set('trust proxy', true);
    await app.init();
    db = app.get(DataSource);
    ob = app.get(OvenbirdGateway);
    worker = app.get(NotificationWorker);
    push = app.get(PushWorker);
    transport = app.get(PushTransport);
    email = app.get(EmailWorker);
    mailTransport = app.get(EmailTransport);
    await worker.onModuleDestroy();
    await push.onModuleDestroy();
    await email.onModuleDestroy();
  });
  afterAll(async () => {
    if (app) await app.close();
  });
  beforeEach(async () => {
    client++;
    await db.query('TRUNCATE users,processed_events,device_states CASCADE');
    ob.mockDevices.length = 0;
    const register = async (email: string) =>
      (
        await request(app.getHttpServer())
          .post('/api/v1/auth/register')
          .set('X-Forwarded-For', `192.0.2.${client}`)
          .send({ email, password: 'password123', name: 'Tester', extra: 'ignored' })
          .expect(201)
      ).body.accessToken;
    token = await register(`${randomUUID()}@test.com`);
    other = await register(`${randomUUID()}@test.com`);
    petId = (
      await request(app.getHttpServer())
        .post('/api/v1/pets')
        .set(auth())
        .send({ name: 'Luna', species: 'dog' })
        .expect(201)
    ).body.id;
  });
  async function link() {
    await request(app.getHttpServer())
      .post('/api/v1/pairing-codes')
      .set(auth())
      .send({})
      .expect(201);
    ob.mockDevices.push({
      deviceId: 'collar-8',
      productId: 'ob.lora.unit',
      name: 'Collar',
      online: true,
      lastSeenAt: new Date(),
      createdAt: new Date(),
    });
    await request(app.getHttpServer())
      .put(`/api/v1/pets/${petId}/device`)
      .set(auth())
      .send({ deviceId: 'collar-8' })
      .expect(200);
  }
  test('auth, errors, pagination and owner isolation', async () => {
    await request(app.getHttpServer())
      .get('/api/v1/pets')
      .expect(401)
      .expect('Content-Type', /application\/problem\+json/);
    const me = await request(app.getHttpServer()).get('/api/v1/auth/me').set(auth()).expect(200);
    expect(me.body.password_hash).toBeUndefined();
    await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: me.body.email, password: 'wrong' })
      .expect(401);
    await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: me.body.email, password: 'password123' })
      .expect(200);
    await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .set('X-Forwarded-For', `192.0.2.${client}`)
      .send({ email: me.body.email, password: 'password123', name: 'Again' })
      .expect(409);
    const denied = await request(app.getHttpServer())
      .get(`/api/v1/pets/${petId}`)
      .set('Authorization', `Bearer ${other}`)
      .expect(404);
    expect(denied.body.code).toBe('PET_NOT_FOUND');
    const list = await request(app.getHttpServer())
      .get('/api/v1/pets?page=1&limit=1')
      .set(auth())
      .expect(200);
    expect(list.body.meta).toEqual({ page: 1, limit: 1, total: 1 });
    await request(app.getHttpServer()).get('/api/v1/pets?limit=101').set(auth()).expect(400);
    await request(app.getHttpServer())
      .patch(`/api/v1/pets/${petId}`)
      .set(auth())
      .send({ name: 'Sol', deviceId: 'malicious' })
      .expect(200);
    expect(
      (await request(app.getHttpServer()).get(`/api/v1/pets/${petId}`).set(auth())).body.deviceId,
    ).toBeNull();
    await request(app.getHttpServer())
      .get('/api/v1/capabilities')
      .expect(200, { apiVersion: '1', variants: ['notifications'] });
    await request(app.getHttpServer()).get('/api/v1/public/lost-pet/x').expect(404);
  });
  test('creating a pet rolls back when its default rules cannot be saved', async () => {
    const { PetsRepository } = await import('../src/pets/pets.repository');
    const failing = jest
      .spyOn(app.get(PetsRepository), 'createDefaultRules')
      .mockRejectedValueOnce(new Error('simulated persistence failure'));
    try {
      await request(app.getHttpServer())
        .post('/api/v1/pets')
        .set(auth())
        .send({ name: 'Rollback', species: 'cat' })
        .expect(500);
      expect((await db.query('SELECT count(*)::int total FROM pets'))[0].total).toBe(1);
      expect((await db.query('SELECT count(*)::int total FROM notification_rules'))[0].total).toBe(
        3,
      );
    } finally {
      failing.mockRestore();
    }
  });
  test('migrations work on an empty isolated schema and are idempotent', async () => {
    const { DataSource } = await import('typeorm');
    expect(db.options.database).toBe('g8_backend_test');
    expect(db.options.port).toBe(55438);
    await db.query('CREATE SCHEMA migration_verification');
    const fresh = new DataSource({
      ...db.options,
      schema: 'migration_verification',
      extra: { options: '-c search_path=migration_verification' },
    });
    try {
      await fresh.initialize();
      expect((await fresh.runMigrations()).map((m) => m.name)).toEqual([
        'InitialSchema1795380000000',
        'EmailNotifications1796150000000',
      ]);
      expect(await fresh.runMigrations()).toEqual([]);
      for (const metadata of fresh.entityMetadatas) {
        const rows = await fresh.query(
          'SELECT column_name FROM information_schema.columns WHERE table_schema=$1 AND table_name=$2',
          ['migration_verification', metadata.tableName],
        );
        expect(rows.map((r: { column_name: string }) => r.column_name).sort()).toEqual(
          metadata.columns.map((c) => c.databaseName).sort(),
        );
      }
    } finally {
      if (fresh.isInitialized) await fresh.destroy();
      await db.query('DROP SCHEMA migration_verification CASCADE');
    }
  });
  test('event, state, alert and outbox are rolled back together on failure', async () => {
    await link();
    await request(app.getHttpServer())
      .patch(`/api/v1/pets/${petId}/notification-rules/low_battery`)
      .set(auth())
      .send({ email: true })
      .expect(200);
    const failing = jest
      .spyOn(app.get(NotificationEventsRepository), 'enqueueEmail')
      .mockRejectedValueOnce(new Error('simulated outbox failure'));
    const event = {
      id: 'rollback-event',
      type: 'device.report',
      data: {
        deviceId: 'collar-8',
        ts: new Date().toISOString(),
        dps: { battery_pct: 5, collar_online: true },
      },
    };
    try {
      await expect(worker.process(event)).rejects.toThrow('simulated outbox failure');
      for (const table of [
        'processed_events',
        'device_states',
        'rule_states',
        'notifications',
        'email_deliveries',
      ])
        expect((await db.query(`SELECT count(*)::int total FROM ${table}`))[0].total).toBe(0);
    } finally {
      failing.mockRestore();
    }
    await worker.process(event);
    expect((await db.query('SELECT count(*)::int total FROM email_deliveries'))[0].total).toBe(1);
    await request(app.getHttpServer())
      .delete(`/api/v1/pets/${petId}/device`)
      .set(auth())
      .expect(204);
    expect((await db.query('SELECT status FROM email_deliveries'))[0].status).toBe('cancelled');
  });
  test('subscription upsert keeps ownership and SKIP LOCKED skips another transaction', async () => {
    const subscription = {
      endpoint: 'https://fcm.googleapis.com/integration',
      keys: {
        p256dh: Buffer.alloc(65, 1).toString('base64url'),
        auth: Buffer.alloc(16, 2).toString('base64url'),
      },
    };
    const created = await request(app.getHttpServer())
      .post('/api/v1/push/subscriptions')
      .set(auth())
      .send(subscription)
      .expect(201);
    const updated = await request(app.getHttpServer())
      .post('/api/v1/push/subscriptions')
      .set(auth())
      .send(subscription)
      .expect(201);
    expect(updated.body.id).toBe(created.body.id);
    await request(app.getHttpServer())
      .post('/api/v1/push/subscriptions')
      .set('Authorization', `Bearer ${other}`)
      .send(subscription)
      .expect(409);
    const { PushDeliveriesRepository } =
      await import('../src/notifications/push/push-deliveries.repository');
    const repository = app.get(PushDeliveriesRepository);
    const first = db.createQueryRunner(),
      second = db.createQueryRunner();
    await first.connect();
    await second.connect();
    await first.startTransaction();
    await second.startTransaction();
    try {
      expect(await repository.lockSubscription([created.body.id], first.manager)).toHaveLength(1);
      expect(await repository.lockSubscription([created.body.id], second.manager)).toEqual([]);
    } finally {
      await first.rollbackTransaction();
      await second.rollbackTransaction();
      await first.release();
      await second.release();
    }
  });
  test('pairing, ownership, idempotent link, embed and delete', async () => {
    await request(app.getHttpServer()).post('/api/v1/embed-token').set(auth()).send({}).expect(409);
    await link();
    await request(app.getHttpServer())
      .put(`/api/v1/pets/${petId}/device`)
      .set(auth())
      .send({ deviceId: 'collar-8' })
      .expect(200);
    const list = await request(app.getHttpServer()).get('/api/v1/devices').set(auth()).expect(200);
    expect(list.body.data[0].petId).toBe(petId);
    expect(
      (
        await request(app.getHttpServer())
          .get('/api/v1/devices')
          .set('Authorization', `Bearer ${other}`)
          .expect(200)
      ).body.data,
    ).toEqual([]);
    await request(app.getHttpServer())
      .post('/api/v1/embed-token')
      .set(auth())
      .send({ petId })
      .expect(200);
    await request(app.getHttpServer())
      .post('/api/v1/embed-token')
      .set('Authorization', `Bearer ${other}`)
      .send({ deviceIds: ['collar-8'] })
      .expect(403);
    await request(app.getHttpServer()).delete(`/api/v1/pets/${petId}`).set(auth()).expect(204);
    expect(
      (await request(app.getHttpServer()).get('/api/v1/devices').set(auth())).body.data[0].petId,
    ).toBeNull();
  });
  test('concurrent pairing allows one active session', async () => {
    const results = await Promise.all(
      [token, other].map((t) =>
        request(app.getHttpServer())
          .post('/api/v1/pairing-codes')
          .set('Authorization', `Bearer ${t}`)
          .send({}),
      ),
    );
    expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
  });
  test('ambiguous device discovery never assigns ownership', async () => {
    await request(app.getHttpServer())
      .post('/api/v1/pairing-codes')
      .set(auth())
      .send({})
      .expect(201);
    for (const id of ['a', 'b'])
      ob.mockDevices.push({
        deviceId: id,
        productId: 'ob.lora.unit',
        createdAt: new Date(),
        online: true,
        name: id,
        lastSeenAt: null,
      });
    await request(app.getHttpServer()).get('/api/v1/devices').set(auth()).expect(409);
    expect(await db.query('SELECT * FROM device_registrations')).toEqual([]);
  });
  test('concurrent links cannot claim the same device twice', async () => {
    await link();
    await request(app.getHttpServer())
      .delete(`/api/v1/pets/${petId}/device`)
      .set(auth())
      .expect(204);
    const second = (
      await request(app.getHttpServer())
        .post('/api/v1/pets')
        .set(auth())
        .send({ name: 'Other', species: 'cat' })
        .expect(201)
    ).body.id;
    const results = await Promise.all(
      [petId, second].map((id) =>
        request(app.getHttpServer())
          .put(`/api/v1/pets/${id}/device`)
          .set(auth())
          .send({ deviceId: 'collar-8' }),
      ),
    );
    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
  });
  test('recreated worker uses persisted incident and event state', async () => {
    await link();
    const event = {
      id: 'persisted',
      type: 'device.report' as const,
      data: {
        deviceId: 'collar-8',
        ts: new Date().toISOString(),
        dps: { battery_pct: 5, collar_online: true },
      },
    };
    await worker.process(event);
    const { NotificationWorker } = await import('../src/notifications/notification.worker');
    const restarted = new NotificationWorker(
      app.get(TransactionExecutor),
      app.get(NotificationEventsRepository),
      ob,
    );
    await restarted.process(event);
    await restarted.process({ ...event, id: 'new-event' });
    expect((await db.query('SELECT count(*)::int total FROM notifications'))[0].total).toBe(1);
    const offline = jest.spyOn(ob, 'status').mockResolvedValue({
      deviceId: 'collar-8',
      online: false,
      lastSeenAt: new Date(event.data.ts),
      dps: {},
    });
    await restarted.reconcile();
    expect((await db.query('SELECT state FROM device_states'))[0].state.unit.value).toBe(false);
    offline.mockRestore();
  });
  test('events are atomic and deduplicated; feed is private', async () => {
    await link();
    const event = {
      id: 'event-1',
      type: 'device.report',
      data: {
        deviceId: 'collar-8',
        ts: new Date().toISOString(),
        dps: { battery_pct: 15, collar_online: true },
      },
    };
    await worker.process(event);
    await worker.process(event);
    const feed = await request(app.getHttpServer())
      .get('/api/v1/notifications')
      .set(auth())
      .expect(200);
    expect(feed.body.meta.total).toBe(1);
    const id = feed.body.data[0].id;
    await request(app.getHttpServer())
      .patch(`/api/v1/notifications/${id}/read`)
      .set('Authorization', `Bearer ${other}`)
      .expect(404);
    await request(app.getHttpServer())
      .patch(`/api/v1/notifications/${id}/read`)
      .set(auth())
      .expect(200);
    expect(
      (await request(app.getHttpServer()).get('/api/v1/notifications?unread=true').set(auth())).body
        .meta.total,
    ).toBe(0);
    await worker.process({
      ...event,
      id: 'old',
      data: { ...event.data, ts: '2000-01-01T00:00:00Z', dps: { battery_pct: 90 } },
    });
    expect((await db.query('SELECT state FROM device_states'))[0].state.battery.value).toBe(15);
  });
  test('email rule requires SMTP configuration and is exposed by the API', async () => {
    await link();
    const host = process.env.MAIL_HOST;
    delete process.env.MAIL_HOST;
    try {
      const unavailable = await request(app.getHttpServer())
        .patch(`/api/v1/pets/${petId}/notification-rules/offline`)
        .set(auth())
        .send({ email: true })
        .expect(503);
      expect(unavailable.body.code).toBe('EMAIL_NOT_CONFIGURED');
    } finally {
      process.env.MAIL_HOST = host;
    }
    const enabled = await request(app.getHttpServer())
      .patch(`/api/v1/pets/${petId}/notification-rules/offline`)
      .set(auth())
      .send({ email: true })
      .expect(200);
    expect(enabled.body.email).toBe(true);
    const rules = await request(app.getHttpServer())
      .get(`/api/v1/pets/${petId}/notification-rules`)
      .set(auth())
      .expect(200);
    expect(rules.body.find((rule: any) => rule.type === 'offline').email).toBe(true);
  });
  test('silence defers and groups Push; expired subscriptions are removed', async () => {
    await link();
    process.env.VAPID_PUBLIC_KEY = 'configured';
    process.env.VAPID_PRIVATE_KEY = 'configured';
    const user = (await request(app.getHttpServer()).get('/api/v1/auth/me').set(auth())).body.id;
    const subId = randomUUID();
    await db.query('INSERT INTO push_subscriptions(id,user_id,endpoint,keys) VALUES($1,$2,$3,$4)', [
      subId,
      user,
      'https://fcm.googleapis.com/test',
      '{}',
    ]);
    await request(app.getHttpServer())
      .patch(`/api/v1/pets/${petId}/notification-rules/low_battery`)
      .set(auth())
      .send({ push: true, email: true })
      .expect(200);
    const { DateTime } = await import('luxon');
    const now = DateTime.utc();
    await request(app.getHttpServer())
      .patch('/api/v1/notification-settings')
      .set(auth())
      .send({
        timezone: 'UTC',
        quiet: {
          enabled: true,
          start: now.minus({ hours: 1 }).toFormat('HH:mm'),
          end: now.plus({ hours: 1 }).toFormat('HH:mm'),
        },
      })
      .expect(200);
    await worker.process({
      id: 'quiet-event',
      type: 'device.report',
      data: {
        deviceId: 'collar-8',
        ts: new Date().toISOString(),
        dps: { battery_pct: 10, collar_online: true },
      },
    });
    expect((await db.query('SELECT * FROM push_deliveries'))[0].deferred).toBe(true);
    expect((await db.query('SELECT * FROM email_deliveries'))[0].deferred).toBe(true);
    const mailSend = jest.spyOn(mailTransport, 'send').mockResolvedValue(undefined);
    await email.deliver();
    expect(mailSend).not.toHaveBeenCalled();
    await request(app.getHttpServer())
      .patch(`/api/v1/pets/${petId}/notification-rules/offline`)
      .set(auth())
      .send({ push: true, delaySeconds: 0 })
      .expect(200);
    await worker.process({
      id: 'quiet-offline',
      type: 'device.offline',
      data: { deviceId: 'collar-8', ts: new Date(Date.now() + 1).toISOString() },
    });
    expect((await db.query('SELECT * FROM push_deliveries')).length).toBe(2);
    const send = jest.spyOn(transport, 'send').mockResolvedValue(undefined);
    await push.deliver();
    expect(send).not.toHaveBeenCalled();
    await request(app.getHttpServer())
      .patch('/api/v1/notification-settings')
      .set(auth())
      .send({ quiet: { enabled: false, start: '22:00', end: '08:00' } })
      .expect(200);
    await push.deliver();
    expect(send).toHaveBeenCalledTimes(1);
    expect(send.mock.calls[0][1]).toMatchObject({
      body: '2 avisos pendientes. Consultá el historial.',
    });
    await email.deliver();
    expect(mailSend).toHaveBeenCalledTimes(1);
    expect(mailSend.mock.calls[0][0]).toMatch(/@test\.com$/);
    expect(mailSend.mock.calls[0][2]).toContain('batería baja');
    await db.query("UPDATE email_deliveries SET status='pending',next_attempt_at=now()");
    mailSend.mockRejectedValue({ code: 'ECONNRESET' });
    await email.deliver();
    const mailRetry = await db.query(
      'SELECT status,attempts,next_attempt_at FROM email_deliveries',
    );
    expect(mailRetry[0].status).toBe('pending');
    expect(mailRetry[0].attempts).toBe(1);
    expect(mailRetry[0].next_attempt_at).toBeInstanceOf(Date);
    mailSend.mockRestore();
    await db.query("UPDATE push_deliveries SET status='pending',next_attempt_at=now()");
    send.mockRejectedValue({ statusCode: 503 });
    await push.deliver();
    const retried = await db.query('SELECT status,attempts,next_attempt_at FROM push_deliveries');
    expect(
      retried.every(
        (d: any) => d.status === 'pending' && d.attempts === 1 && d.next_attempt_at > new Date(),
      ),
    ).toBe(true);
    await db.query("UPDATE push_deliveries SET status='pending',next_attempt_at=now()");
    send.mockRejectedValue({ statusCode: 410 });
    await push.deliver();
    expect(await db.query('SELECT * FROM push_subscriptions')).toEqual([]);
    send.mockRestore();
    delete process.env.VAPID_PUBLIC_KEY;
    delete process.env.VAPID_PRIVATE_KEY;
  });
});
