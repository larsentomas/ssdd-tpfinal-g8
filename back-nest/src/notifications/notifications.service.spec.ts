import { Test } from '@nestjs/testing';
import { mockProvider, pet } from '../../test/support/unit';
import { PetsService } from '../pets/pets.service';
import { NotificationRule } from './entities/notification-rule.entity';
import { NotificationsRepository } from './notifications.repository';
import { NotificationsService } from './notifications.service';

describe('NotificationsService', () => {
  let service: NotificationsService,
    repository: jest.Mocked<NotificationsRepository>,
    pets: jest.Mocked<PetsService>;
  beforeEach(async () => {
    repository = mockProvider(NotificationsRepository);
    pets = mockProvider(PetsService);
    pets.owned.mockResolvedValue(pet());
    const module = await Test.createTestingModule({
      providers: [
        NotificationsService,
        { provide: NotificationsRepository, useValue: repository },
        { provide: PetsService, useValue: pets },
      ],
    }).compile();
    service = module.get(NotificationsService);
  });
  test('rejects invalid timezone and quiet intervals before writing', async () => {
    await expect(
      service.updateSettings('owner', { timezone: 'invalid/zone' }),
    ).rejects.toMatchObject({ status: 400 });
    await expect(
      service.updateSettings('owner', { quiet: { enabled: true, start: '22:00', end: '22:00' } }),
    ).rejects.toMatchObject({ status: 400 });
    expect(repository.updateSettings).not.toHaveBeenCalled();
  });
  test('changing preferences wakes both deferred channels', async () => {
    repository.settings.mockResolvedValue([
      { timezone: 'UTC', quiet: { enabled: false, start: '22:00', end: '08:00' } },
    ]);
    expect((await service.updateSettings('owner', { timezone: 'UTC' })).timezone).toBe('UTC');
    expect(repository.reschedulePush).toHaveBeenCalledWith(['owner']);
    expect(repository.rescheduleEmail).toHaveBeenCalledWith(['owner']);
  });
  test('validates rule-specific parameters', async () => {
    await expect(
      service.updateRule('owner', 'pet', 'offline', { threshold: 20 }),
    ).rejects.toMatchObject({ status: 400 });
    expect(repository.updateRule).not.toHaveBeenCalled();
  });
  test('disabling email cancels queued mail and preserves public field names', async () => {
    repository.updateRule.mockResolvedValue([
      Object.assign(new NotificationRule(), {
        pet_id: 'pet',
        type: 'low_battery',
        enabled: true,
        push: false,
        email: false,
        threshold: 20,
        delay_seconds: 30,
        cooldown_seconds: 300,
      }),
    ]);
    expect(await service.updateRule('owner', 'pet', 'low_battery', { email: false })).toMatchObject(
      { email: false, cooldownSeconds: 300 },
    );
    expect(repository.cancelRuleEmail).toHaveBeenCalledWith(['pet', 'low_battery']);
  });
  test('feed checks pet ownership and passes all filters', async () => {
    repository.countFeed.mockResolvedValue([{ total: 0 }]);
    expect(
      await service.feed('owner', {
        petId: 'pet',
        type: 'offline',
        unread: 'true',
        page: 2,
        limit: 10,
      }),
    ).toEqual({ data: [], meta: { page: 2, limit: 10, total: 0 } });
    expect(pets.owned).toHaveBeenCalledWith('owner', 'pet');
    expect(repository.listFeed).toHaveBeenCalledWith(['owner', 'pet', 'offline', 'true', 10, 10]);
  });
});
