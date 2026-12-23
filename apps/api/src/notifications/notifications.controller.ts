import { Controller, Get, HttpCode, Inject, Post } from '@nestjs/common';
import { ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { listOf, notificationSchema } from '@freshfactory/contracts';
import { CustomerOnly, FromCustomer, type CurrentCustomer } from '../auth/access.js';
import { toOpenApi } from '../common/to-open-api.js';
import { NotificationsService } from './notifications.service.js';

@ApiTags('Customer messages')
@CustomerOnly()
@Controller('me/notifications')
export class NotificationsController {
  constructor(@Inject(NotificationsService) private readonly notifications: NotificationsService) {}

  @Get()
  @ApiOkResponse({ schema: toOpenApi(listOf(notificationSchema)) })
  list(@FromCustomer() customer: CurrentCustomer) {
    return this.notifications.list(customer.id);
  }

  @Post('read')
  @HttpCode(204)
  markAllRead(@FromCustomer() customer: CurrentCustomer) {
    return this.notifications.markAllRead(customer.id);
  }
}
