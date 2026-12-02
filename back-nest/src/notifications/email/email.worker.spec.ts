import { Test } from '@nestjs/testing';
import { context, mockProvider, transactions } from '../../../test/support/unit';
import { TransactionExecutor } from '../../database/transaction.executor';
import { EmailDelivery } from '../entities/email-delivery.entity';
import { NotificationSettings } from '../entities/notification-settings.entity';
import { EmailDeliveriesRepository } from './email-deliveries.repository';
import { EmailTransport } from './email.transport';
import { EmailWorker } from './email.worker';

describe('EmailWorker', () => {
  let worker: EmailWorker, repository: jest.Mocked<EmailDeliveriesRepository>;
  const transport = { send: jest.fn() };
  const original = process.env.MAIL_HOST;
  beforeEach(async () => {
    process.env.MAIL_HOST = 'smtp.test';
    transport.send.mockReset().mockResolvedValue(undefined);
    repository = mockProvider(EmailDeliveriesRepository);
    repository.dueDeliveries.mockResolvedValue([{ id: 'delivery' }]);
    repository.lockDelivery.mockResolvedValue([
      Object.assign(new EmailDelivery(), {
        id: 'delivery',
        user_id: 'owner',
        notification_id: 'notice',
        status: 'pending',
        attempts: 0,
        next_attempt_at: new Date(),
        deferred: false,
        claimed_at: null,
        message: 'Aviso',
        pet_name: 'Luna\r\nSubject:',
        type: 'offline',
        email: 'owner@example.test',
      }),
    ]);
    repository.deliveryRule.mockResolvedValue([
      { enabled: true, email: true, device_id: 'collar' },
    ]);
    repository.settings.mockResolvedValue([
      Object.assign(new NotificationSettings(), {
        user_id: 'owner',
        timezone: 'UTC',
        quiet: { enabled: false, start: '22:00', end: '08:00' },
      }),
    ]);
    const module = await Test.createTestingModule({
      providers: [
        EmailWorker,
        { provide: EmailDeliveriesRepository, useValue: repository },
        { provide: EmailTransport, useValue: transport },
        { provide: TransactionExecutor, useValue: transactions },
      ],
    }).compile();
    worker = module.get(EmailWorker);
  });
  afterAll(() => {
    if (original === undefined) delete process.env.MAIL_HOST;
    else process.env.MAIL_HOST = original;
  });
  test('sends sanitized subjects and records success', async () => {
    await worker.deliver();
    expect(transport.send).toHaveBeenCalledWith(
      'owner@example.test',
      expect.not.stringMatching(/[\r\n]/),
      'Aviso',
    );
    expect(repository.markSent).toHaveBeenCalledWith(['delivery'], context);
  });
  test('cancels deliveries when their rule is disabled', async () => {
    repository.deliveryRule.mockResolvedValue([
      { enabled: false, email: true, device_id: 'collar' },
    ]);
    await worker.deliver();
    expect(repository.cancelDelivery).toHaveBeenCalledWith(['delivery'], context);
    expect(transport.send).not.toHaveBeenCalled();
  });
  test('skips locked work', async () => {
    repository.lockDelivery.mockResolvedValue([]);
    await worker.deliver();
    expect(transport.send).not.toHaveBeenCalled();
  });
  test.each([
    [450, 'pending'],
    [550, 'failed'],
  ])('handles SMTP %s as %s', async (responseCode, status) => {
    transport.send.mockRejectedValue({ responseCode });
    await worker.deliver();
    expect(repository.recordFailure).toHaveBeenCalledWith(
      ['delivery', 1, status, expect.any(Date)],
      context,
    );
  });
});
