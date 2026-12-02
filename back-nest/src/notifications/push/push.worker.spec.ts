import { Test } from '@nestjs/testing';
import { context, mockProvider, transactions } from '../../../test/support/unit';
import { TransactionExecutor } from '../../database/transaction.executor';
import { NotificationSettings } from '../entities/notification-settings.entity';
import { PushDelivery } from '../entities/push-delivery.entity';
import { PushSubscription } from '../entities/push-subscription.entity';
import { PushDeliveriesRepository } from './push-deliveries.repository';
import { PushTransport } from './push.transport';
import { PushWorker } from './push.worker';

describe('PushWorker', () => {
  let worker: PushWorker, repository: jest.Mocked<PushDeliveriesRepository>;
  const transport = { send: jest.fn() };
  const original = process.env.VAPID_PRIVATE_KEY;
  beforeEach(async () => {
    process.env.VAPID_PRIVATE_KEY = 'unit-test';
    transport.send.mockReset().mockResolvedValue(undefined);
    repository = mockProvider(PushDeliveriesRepository);
    repository.dueSubscriptions.mockResolvedValue([{ subscription_id: 'sub' }]);
    repository.lockSubscription.mockResolvedValue([
      Object.assign(new PushSubscription(), {
        id: 'sub',
        user_id: 'owner',
        endpoint: 'https://fcm.googleapis.com/test',
        keys: { p256dh: 'key', auth: 'auth' },
      }),
    ]);
    repository.settings.mockResolvedValue([
      Object.assign(new NotificationSettings(), {
        user_id: 'owner',
        timezone: 'UTC',
        quiet: { enabled: false, start: '22:00', end: '08:00' },
      }),
    ]);
    repository.pendingDeliveries.mockResolvedValue([
      Object.assign(new PushDelivery(), {
        id: 'delivery',
        user_id: 'owner',
        subscription_id: 'sub',
        notification_id: 'notice',
        status: 'pending',
        attempts: 0,
        next_attempt_at: new Date(),
        deferred: false,
        delivery_tag: null,
        message: 'Aviso',
      }),
    ]);
    const module = await Test.createTestingModule({
      providers: [
        PushWorker,
        { provide: PushDeliveriesRepository, useValue: repository },
        { provide: PushTransport, useValue: transport },
        { provide: TransactionExecutor, useValue: transactions },
      ],
    }).compile();
    worker = module.get(PushWorker);
  });
  afterAll(() => {
    if (original === undefined) delete process.env.VAPID_PRIVATE_KEY;
    else process.env.VAPID_PRIVATE_KEY = original;
  });
  test('sends and records success in the locked subscription transaction', async () => {
    await worker.deliver();
    expect(transport.send).toHaveBeenCalledWith(
      expect.objectContaining({ endpoint: 'https://fcm.googleapis.com/test' }),
      expect.objectContaining({ body: 'Aviso' }),
    );
    expect(repository.cancelInvalidDeliveries).toHaveBeenCalledWith(['sub'], context);
    expect(repository.markSent).toHaveBeenCalledWith([['delivery']], context);
  });
  test('does not send work locked by another worker', async () => {
    repository.lockSubscription.mockResolvedValue([]);
    await worker.deliver();
    expect(transport.send).not.toHaveBeenCalled();
  });
  test('removes expired subscriptions', async () => {
    transport.send.mockRejectedValue({ statusCode: 410 });
    await worker.deliver();
    expect(repository.deleteSubscription).toHaveBeenCalledWith(['sub'], context);
    expect(repository.recordFailure).not.toHaveBeenCalled();
  });
  test.each([
    [503, 'pending'],
    [400, 'failed'],
  ])('handles HTTP %s as %s', async (statusCode, status) => {
    transport.send.mockRejectedValue({ statusCode });
    await worker.deliver();
    expect(repository.recordFailure).toHaveBeenCalledWith(
      [['delivery'], 1, status, expect.any(Date)],
      context,
    );
    expect(repository.markSent).not.toHaveBeenCalled();
  });
});
