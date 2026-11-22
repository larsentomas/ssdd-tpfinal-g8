import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { DatabaseModule } from './database.service';
import { HealthController } from './health.controller';
import { AuthModule } from './auth';
import { PetsModule } from './pets';
import { DevicesModule } from './devices';
import { OvenbirdModule } from './ovenbird';
import { NotificationsModule } from './notifications';
import { validateEnvironment } from './environment';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, validate: validateEnvironment }),
    DatabaseModule,
    AuthModule,
    PetsModule,
    OvenbirdModule,
    DevicesModule,
    NotificationsModule,
  ],
  controllers: [HealthController],
})
export class AppModule {}
