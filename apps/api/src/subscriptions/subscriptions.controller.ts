import { Body, Controller, Get, HttpCode, Inject, Param, Patch, Post, Put } from '@nestjs/common';
import { ApiBody, ApiCreatedResponse, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import {
  changeDeliverySchema,
  createSubscriptionSchema,
  dateSchema,
  listOf,
  pauseSchema,
  subscriptionSchema,
  subscriptionSummarySchema,
  updateSubscriptionSchema,
  type ChangeDelivery,
  type CreateSubscription,
  type Pause,
  type UpdateSubscription,
} from '@freshfactory/contracts';
import { CustomerOnly, FromCustomer, type CurrentCustomer } from '../auth/access.js';
import { toOpenApi } from '../common/to-open-api.js';
import { ZodValidationPipe } from '../common/zod-validation.pipe.js';
import { SubscriptionsService } from './subscriptions.service.js';

@ApiTags('Plans')
@CustomerOnly()
@Controller('subscriptions')
export class SubscriptionsController {
  constructor(@Inject(SubscriptionsService) private readonly plans: SubscriptionsService) {}

  @Get()
  @ApiOkResponse({ schema: toOpenApi(listOf(subscriptionSummarySchema)) })
  list(@FromCustomer() customer: CurrentCustomer) {
    return this.plans.list(customer.id);
  }

  @Post()
  @ApiBody({ schema: toOpenApi(createSubscriptionSchema) })
  @ApiCreatedResponse({ schema: toOpenApi(subscriptionSchema) })
  create(
    @FromCustomer() customer: CurrentCustomer,
    @Body(new ZodValidationPipe(createSubscriptionSchema)) body: CreateSubscription,
  ) {
    return this.plans.create(customer.id, body);
  }

  @Get(':id')
  @ApiOkResponse({ schema: toOpenApi(subscriptionSchema) })
  get(@FromCustomer() customer: CurrentCustomer, @Param('id') id: string) {
    return this.plans.getOwn(customer.id, id);
  }

  @Patch(':id')
  @ApiBody({ schema: toOpenApi(updateSubscriptionSchema) })
  update(
    @FromCustomer() customer: CurrentCustomer,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(updateSubscriptionSchema)) body: UpdateSubscription,
  ) {
    return this.plans.update(customer.id, id, body);
  }

  @Post(':id/pause')
  @HttpCode(200)
  @ApiBody({ schema: toOpenApi(pauseSchema) })
  pause(
    @FromCustomer() customer: CurrentCustomer,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(pauseSchema)) body: Pause,
  ) {
    return this.plans.pause({ customerId: customer.id }, id, body);
  }

  @Post(':id/resume')
  @HttpCode(200)
  resume(@FromCustomer() customer: CurrentCustomer, @Param('id') id: string) {
    return this.plans.resume(customer.id, id);
  }

  @Post(':id/cancel')
  @HttpCode(200)
  cancel(@FromCustomer() customer: CurrentCustomer, @Param('id') id: string) {
    return this.plans.cancel({ customerId: customer.id }, id);
  }

  @Put(':id/deliveries/:date')
  @ApiBody({ schema: toOpenApi(changeDeliverySchema) })
  changeDelivery(
    @FromCustomer() customer: CurrentCustomer,
    @Param('id') id: string,
    @Param('date', new ZodValidationPipe(dateSchema)) date: string,
    @Body(new ZodValidationPipe(changeDeliverySchema)) body: ChangeDelivery,
  ) {
    return this.plans.changeDelivery({ customerId: customer.id }, id, date, body);
  }
}
