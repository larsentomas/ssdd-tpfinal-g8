import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import { ApiExtension } from '@nestjs/swagger';
import { NotificationsService } from './notifications.service';

import { FeedDto } from './dto/feed.dto';
import { RuleDto } from './dto/rule.dto';
import { SettingsDto } from './dto/settings.dto';
import { SubscriptionDto } from './dto/subscription.dto';

import { fail } from '../common/views';

import { NotificationWorker } from './notification.worker';

@ApiExtension('x-variant', 'notifications')
@Controller()
export class NotificationsController {
  constructor(
    private n: NotificationsService,
    private worker: NotificationWorker,
  ) {}
  @Get('notification-settings') settings(@Req() r: any): Promise<any> {
    return this.n.settings(r.user.id);
  }
  @Patch('notification-settings') updateSettings(
    @Req() r: any,
    @Body() d: SettingsDto,
  ): Promise<any> {
    return this.n.updateSettings(r.user.id, d);
  }
  @Get('pets/:petId/notification-rules') rules(
    @Req() r: any,
    @Param('petId', ParseUUIDPipe) id: string,
  ) {
    return this.n.rules(r.user.id, id);
  }
  @Patch('pets/:petId/notification-rules/:type') updateRule(
    @Req() r: any,
    @Param('petId', ParseUUIDPipe) id: string,
    @Param('type') type: string,
    @Body() d: RuleDto,
  ) {
    return this.n.updateRule(r.user.id, id, type, d);
  }
  @Get('notifications') feed(@Req() r: any, @Query() q: FeedDto) {
    return this.n.feed(r.user.id, q);
  }
  @Patch('notifications/:id/read') read(@Req() r: any, @Param('id', ParseUUIDPipe) id: string) {
    return this.n.read(r.user.id, id);
  }
  @Get('push/public-key') key() {
    if (!process.env.VAPID_PUBLIC_KEY)
      fail(503, 'PUSH_NOT_CONFIGURED', 'Web Push is not configured.');
    return { publicKey: process.env.VAPID_PUBLIC_KEY };
  }
  @Post('push/subscriptions') subscribe(@Req() r: any, @Body() d: SubscriptionDto) {
    return this.n.subscribe(r.user.id, d);
  }
  @Delete('push/subscriptions/:id') @HttpCode(204) unsubscribe(
    @Req() r: any,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.n.unsubscribe(r.user.id, id);
  }
  @Get('integration-health') async health(@Req() r: any) {
    return { ...this.worker.diagnostics, ...(await this.n.deliveryHealth(r.user.id)) };
  }
}
