import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { EmailDeliveriesRepository } from './email/email-deliveries.repository';
import { EmailDelivery } from './entities/email-delivery.entity';
import { Notification } from './entities/notification.entity';
import { ProcessedEvent } from './entities/processed-event.entity';
import { PushDelivery } from './entities/push-delivery.entity';
import { NotificationEventsRepository } from './notification-events.repository';
import { NotificationsRepository } from './notifications.repository';
import { PushDeliveriesRepository } from './push/push-deliveries.repository';
@Module({
  imports: [TypeOrmModule.forFeature([Notification, ProcessedEvent, PushDelivery, EmailDelivery])],
  providers: [
    NotificationsRepository,
    NotificationEventsRepository,
    PushDeliveriesRepository,
    EmailDeliveriesRepository,
  ],
  exports: [
    NotificationsRepository,
    NotificationEventsRepository,
    PushDeliveriesRepository,
    EmailDeliveriesRepository,
  ],
})
export class NotificationsPersistenceModule {}
