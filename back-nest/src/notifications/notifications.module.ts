import { Module } from '@nestjs/common';
import { NotificationsPersistenceModule } from './notifications-persistence.module';
import { NotificationsController } from './notifications.controller';
import { NotificationsService } from './notifications.service';

import { PetsModule } from '../pets/pets.module';

import { NotificationWorker } from './notification.worker';

import { PushTransport } from './push/push.transport';
import { PushWorker } from './push/push.worker';

import { EmailTransport } from './email/email.transport';
import { EmailWorker } from './email/email.worker';

@Module({
  imports: [NotificationsPersistenceModule, PetsModule],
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
