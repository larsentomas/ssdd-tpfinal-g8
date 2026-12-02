import { Module } from '@nestjs/common';
import { PetsPersistenceModule } from './pets-persistence.module';
import { PetsController } from './pets.controller';
import { PetsService } from './pets.service';

@Module({
  imports: [PetsPersistenceModule],
  controllers: [PetsController],
  providers: [PetsService],
  exports: [PetsService],
})
export class PetsModule {}
