import { Test } from '@nestjs/testing';
import { context, mockProvider, pet, transactions } from '../../test/support/unit';
import { TransactionExecutor } from '../database/transaction.executor';
import { CloudDevice, OvenbirdGateway } from '../ovenbird/ovenbird.gateway';
import { PetsService } from '../pets/pets.service';
import { DevicesRepository } from './devices.repository';
import { DevicesService } from './devices.service';
import { DeviceRegistration } from './entities/device-registration.entity';
import { PairingSession } from './entities/pairing-session.entity';

describe('DevicesService', () => {
  let service: DevicesService,
    repository: jest.Mocked<DevicesRepository>,
    pets: jest.Mocked<PetsService>,
    cloud: jest.Mocked<OvenbirdGateway>;
  const device: CloudDevice = {
    deviceId: 'collar',
    productId: 'ob.lora.unit',
    name: 'Collar',
    online: true,
    createdAt: new Date(),
    lastSeenAt: null,
  };
  beforeEach(async () => {
    repository = mockProvider(DevicesRepository);
    pets = mockProvider(PetsService);
    cloud = mockProvider(OvenbirdGateway);
    pets.owned.mockResolvedValue(pet());
    cloud.devices.mockResolvedValue([device]);
    const module = await Test.createTestingModule({
      providers: [
        DevicesService,
        { provide: DevicesRepository, useValue: repository },
        { provide: PetsService, useValue: pets },
        { provide: OvenbirdGateway, useValue: cloud },
        { provide: TransactionExecutor, useValue: transactions },
      ],
    }).compile();
    service = module.get(DevicesService);
  });
  test('rejects an active pairing session before requesting a code', async () => {
    repository.activeSession.mockResolvedValue([{ id: 'session' }]);
    await expect(service.pairing('owner')).rejects.toMatchObject({ status: 409 });
    expect(repository.lockPairing).toHaveBeenCalledWith([], context);
    expect(cloud.code).not.toHaveBeenCalled();
  });
  test('marks ambiguous discovery without registering either candidate', async () => {
    repository.latestSession.mockResolvedValue([
      Object.assign(new PairingSession(), {
        id: 'session',
        user_id: 'owner',
        baseline: [],
        status: 'active',
        started_at: new Date(Date.now() - 10000),
        expires_at: new Date(Date.now() + 10000),
      }),
    ]);
    cloud.devices.mockResolvedValue([device, { ...device, deviceId: 'other' }]);
    await expect(service.discover('owner')).rejects.toMatchObject({ status: 409 });
    expect(repository.markAmbiguous).toHaveBeenCalledWith(['session'], context);
    expect(repository.registerDevice).not.toHaveBeenCalled();
  });
  test('linking the same device is idempotent', async () => {
    pets.owned.mockResolvedValue(pet({ device_id: 'collar' }));
    repository.lockRegistration.mockResolvedValue([
      Object.assign(new DeviceRegistration(), {
        device_id: 'collar',
        user_id: 'owner',
        session_id: null,
        created_at: new Date(),
      }),
    ]);
    expect((await service.link('owner', 'pet', 'collar')).deviceId).toBe('collar');
    expect(repository.linkPet).not.toHaveBeenCalled();
  });
  test('a foreign device cannot be linked', async () => {
    await expect(service.link('owner', 'pet', 'collar')).rejects.toMatchObject({ status: 404 });
    expect(repository.linkPet).not.toHaveBeenCalled();
  });
  test('embed verifies ownership before invoking the SDK', async () => {
    repository.ownedLinkedPets.mockResolvedValue([
      pet({ device_id: 'collar' }) as ReturnType<typeof pet> & { device_id: string },
    ]);
    await expect(
      service.embed('owner', { deviceIds: ['foreign'], ttlS: 900 }),
    ).rejects.toMatchObject({ status: 403 });
    expect(cloud.embed).not.toHaveBeenCalled();
  });
  test('embed rejects empty selections and more than 50 devices', async () => {
    await expect(service.embed('owner', { ttlS: 900 })).rejects.toMatchObject({ status: 409 });
    await expect(
      service.embed('owner', {
        deviceIds: Array.from({ length: 51 }, (_, i) => String(i)),
        ttlS: 900,
      }),
    ).rejects.toMatchObject({ status: 400 });
  });
});
