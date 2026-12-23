import { Body, Controller, Get, HttpCode, Inject, Param, Post, Put, Query } from '@nestjs/common';
import { ApiBody, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import {
  adminChangeDeliverySchema,
  adminPauseSchema,
  adminSubscriptionSchema,
  adminSubscriptionSummarySchema,
  dateSchema,
  listOf,
  planReasonSchema,
  subscriptionFilterSchema,
  subscriptionSettingsSchema,
  type AdminChangeDelivery,
  type AdminPause,
  type SubscriptionFilter,
  type SubscriptionSettings,
} from '@freshfactory/contracts';
import { StaffOnly } from '../auth/access.js';
import { FromActor } from '../auth/actor.js';
import { toOpenApi } from '../common/to-open-api.js';
import { ZodValidationPipe } from '../common/zod-validation.pipe.js';
import { SettingsService } from '../settings/settings.service.js';
import type { Actor } from '../staff/staff.service.js';
import { SubscriptionsService } from './subscriptions.service.js';

@ApiTags('Plan management')
@StaffOnly({ permission: 'plans.change' })
@Controller('admin')
export class AdminSubscriptionsController {
  constructor(
    @Inject(SubscriptionsService) private readonly plans: SubscriptionsService,
    @Inject(SettingsService) private readonly settings: SettingsService,
  ) {}

  @Get('subscriptions')
  @StaffOnly({ permission: 'customer.view' })
  @ApiOkResponse({ schema: toOpenApi(listOf(adminSubscriptionSummarySchema)) })
  list(@Query(new ZodValidationPipe(subscriptionFilterSchema)) filter: SubscriptionFilter) {
    return this.plans.listAll(filter);
  }

  @Get('subscriptions/:id')
  @StaffOnly({ permission: 'customer.view' })
  @ApiOkResponse({ schema: toOpenApi(adminSubscriptionSchema) })
  get(@Param('id') id: string) {
    return this.plans.get(id);
  }

  @Post('subscriptions/:id/pause')
  @HttpCode(200)
  @ApiBody({ schema: toOpenApi(adminPauseSchema) })
  pause(
    @FromActor() staff: Actor,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(adminPauseSchema)) { reason, ...pause }: AdminPause,
  ) {
    return this.plans.pause({ staff, reason }, id, pause);
  }

  @Post('subscriptions/:id/cancel')
  @HttpCode(200)
  @ApiBody({ schema: toOpenApi(planReasonSchema) })
  cancel(
    @FromActor() staff: Actor,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(planReasonSchema)) { reason }: { reason: string },
  ) {
    return this.plans.cancel({ staff, reason }, id);
  }

  @Put('subscriptions/:id/deliveries/:date')
  @ApiBody({ schema: toOpenApi(adminChangeDeliverySchema) })
  changeDelivery(
    @FromActor() staff: Actor,
    @Param('id') id: string,
    @Param('date', new ZodValidationPipe(dateSchema)) date: string,
    @Body(new ZodValidationPipe(adminChangeDeliverySchema)) { skip, reason }: AdminChangeDelivery,
  ) {
    return this.plans.changeDelivery({ staff, reason }, id, date, { skip });
  }

  @Get('subscription-settings')
  @StaffOnly({ permission: 'orders.settings' })
  @ApiOkResponse({ schema: toOpenApi(subscriptionSettingsSchema) })
  getSettings() {
    return this.settings.getSubscriptions();
  }

  @Put('subscription-settings')
  @StaffOnly({ permission: 'orders.settings' })
  @ApiBody({ schema: toOpenApi(subscriptionSettingsSchema) })
  updateSettings(
    @FromActor() actor: Actor,
    @Body(new ZodValidationPipe(subscriptionSettingsSchema)) body: SubscriptionSettings,
  ) {
    return this.settings.updateSubscriptions(actor, body);
  }
}
