import { User } from '../auth/entities/user.entity';

import { Pet } from '../pets/entities/pet.entity';

import { PairingSession } from '../devices/entities/pairing-session.entity';

import { DeviceRegistration } from '../devices/entities/device-registration.entity';

import { NotificationSettings } from '../notifications/entities/notification-settings.entity';

import { NotificationRule } from '../notifications/entities/notification-rule.entity';

import { DeviceStateRecord } from '../notifications/entities/device-state-record.entity';

import { RuleStateRecord } from '../notifications/entities/rule-state-record.entity';

import { ProcessedEvent } from '../notifications/entities/processed-event.entity';

import { Notification } from '../notifications/entities/notification.entity';

import { PushSubscription } from '../notifications/entities/push-subscription.entity';

import { PushDelivery } from '../notifications/entities/push-delivery.entity';

import { EmailDelivery } from '../notifications/entities/email-delivery.entity';

export const entities = [
  User,
  Pet,
  PairingSession,
  DeviceRegistration,
  NotificationSettings,
  NotificationRule,
  DeviceStateRecord,
  RuleStateRecord,
  ProcessedEvent,
  Notification,
  PushSubscription,
  PushDelivery,
  EmailDelivery,
];
