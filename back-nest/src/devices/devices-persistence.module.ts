import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { DevicesRepository } from './devices.repository';
import { PairingSession } from './entities/pairing-session.entity';
@Module({
  imports: [TypeOrmModule.forFeature([PairingSession])],
  providers: [DevicesRepository],
  exports: [DevicesRepository],
})
export class DevicesPersistenceModule {}
