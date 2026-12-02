import { Module } from '@nestjs/common';
import { DevicesPersistenceModule } from './devices-persistence.module';
import { DevicesController } from './devices.controller';
import { DevicesService } from './devices.service';

import { PetsModule } from '../pets/pets.module';

@Module({
  imports: [DevicesPersistenceModule, PetsModule],
  controllers: [DevicesController],
  providers: [DevicesService],
})
export class DevicesModule {}
