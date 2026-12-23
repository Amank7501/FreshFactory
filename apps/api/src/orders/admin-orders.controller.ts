import { Body, Controller, Get, HttpCode, Inject, Param, Post, Put, Query } from '@nestjs/common';
import { ApiBody, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import {
  adminOrderSchema,
  adminOrderSummarySchema,
  cancelOrderSchema,
  listOf,
  orderSettingsSchema,
  type OrderSettings,
} from '@freshfactory/contracts';
import { z } from 'zod';
import { FromStaff, StaffOnly, type CurrentStaff } from '../auth/access.js';
import { FromActor } from '../auth/actor.js';
import { toOpenApi } from '../common/to-open-api.js';
import { ZodValidationPipe } from '../common/zod-validation.pipe.js';
import { SettingsService } from '../settings/settings.service.js';
import type { Actor } from '../staff/staff.service.js';
import { AdminOrdersService } from './admin-orders.service.js';
import { cursorSchema } from './orders.controller.js';

const querySchema = cursorSchema.extend({
  number: z
    .string()
    .trim()
    .toUpperCase()
    .max(20)
    .transform((value) => value || undefined)
    .optional(),
});

@ApiTags('Order management')
@StaffOnly({ permission: 'orders.view' })
@Controller('admin')
export class AdminOrdersController {
  constructor(
    @Inject(AdminOrdersService) private readonly orders: AdminOrdersService,
    @Inject(SettingsService) private readonly settings: SettingsService,
  ) {}

  @Get('orders')
  @ApiOkResponse({ schema: toOpenApi(listOf(adminOrderSummarySchema)) })
  list(@Query(new ZodValidationPipe(querySchema)) query: z.infer<typeof querySchema>) {
    return this.orders.list(query);
  }

  @Get('orders/:id')
  @ApiOkResponse({ schema: toOpenApi(adminOrderSchema) })
  get(@Param('id') id: string) {
    return this.orders.get(id);
  }

  @Post('orders/:id/cancel')
  @HttpCode(200)
  @StaffOnly({ permission: 'orders.cancel' })
  @ApiBody({ schema: toOpenApi(cancelOrderSchema) })
  cancel(
    @FromStaff() staff: CurrentStaff,
    @FromActor() actor: Actor,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(cancelOrderSchema)) body: { reason: string },
  ) {
    return this.orders.cancel({ ...actor, id: staff.id }, id, body.reason);
  }

  @Get('order-settings')
  @StaffOnly({ permission: 'orders.settings' })
  @ApiOkResponse({ schema: toOpenApi(orderSettingsSchema) })
  getSettings() {
    return this.settings.getOrders();
  }

  @Put('order-settings')
  @StaffOnly({ permission: 'orders.settings' })
  @ApiBody({ schema: toOpenApi(orderSettingsSchema) })
  updateSettings(
    @FromActor() actor: Actor,
    @Body(new ZodValidationPipe(orderSettingsSchema)) body: OrderSettings,
  ) {
    return this.settings.updateOrders(actor, body);
  }
}
