import { Body, Controller, Get, HttpCode, Inject, Param, Post, Put, Query } from '@nestjs/common';
import { ApiBody, ApiCreatedResponse, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import {
  adminOrderSchema,
  adminOrderSummarySchema,
  cancelOrderSchema,
  changeStepResultSchema,
  changeStepSchema,
  createRefundRequestSchema,
  createReplacementSchema,
  dateSchema,
  declineRefundSchema,
  listOf,
  orderFilterSchema,
  orderLinkSchema,
  orderSettingsSchema,
  preparationSchema,
  refundRequestSchema,
  refundRequestStatusSchema,
  type ChangeStep,
  type CreateRefundRequest,
  type CreateReplacement,
  type OrderFilter,
  type RefundRequestStatus,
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
import { RefundRequestsService } from './refund-requests.service.js';
import { ReplacementsService } from './replacements.service.js';

const preparationQuerySchema = z.object({ date: dateSchema });
const requestQuerySchema = z.object({ status: refundRequestStatusSchema.default('PENDING') });

@ApiTags('Order management')
@StaffOnly({ permission: 'orders.view' })
@Controller('admin')
export class AdminOrdersController {
  constructor(
    @Inject(AdminOrdersService) private readonly orders: AdminOrdersService,
    @Inject(RefundRequestsService) private readonly refunds: RefundRequestsService,
    @Inject(ReplacementsService) private readonly replacements: ReplacementsService,
    @Inject(SettingsService) private readonly settings: SettingsService,
  ) {}

  @Get('orders')
  @ApiOkResponse({ schema: toOpenApi(listOf(adminOrderSummarySchema)) })
  list(@Query(new ZodValidationPipe(orderFilterSchema)) filter: OrderFilter) {
    return this.orders.list(filter);
  }

  @Post('orders/status')
  @HttpCode(200)
  @StaffOnly({ permission: 'orders.prepare' })
  @ApiBody({ schema: toOpenApi(changeStepSchema) })
  @ApiOkResponse({ schema: toOpenApi(changeStepResultSchema) })
  changeStep(
    @FromStaff() staff: CurrentStaff,
    @FromActor() actor: Actor,
    @Body(new ZodValidationPipe(changeStepSchema)) body: ChangeStep,
  ) {
    return this.orders.changeStep({ ...actor, id: staff.id }, body);
  }

  @Get('preparation')
  @ApiOkResponse({ schema: toOpenApi(preparationSchema) })
  preparation(@Query(new ZodValidationPipe(preparationQuerySchema)) query: { date: string }) {
    return this.orders.preparation(query.date);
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

  @Post('orders/:id/replacement')
  @StaffOnly({ permission: 'orders.replace' })
  @ApiBody({ schema: toOpenApi(createReplacementSchema) })
  @ApiCreatedResponse({ schema: toOpenApi(orderLinkSchema) })
  replace(
    @FromStaff() staff: CurrentStaff,
    @FromActor() actor: Actor,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(createReplacementSchema)) body: CreateReplacement,
  ) {
    return this.replacements.create({ ...actor, id: staff.id }, id, body);
  }

  @Post('orders/:id/refund-requests')
  @StaffOnly({ permission: 'tickets.handle' })
  @ApiBody({ schema: toOpenApi(createRefundRequestSchema) })
  requestRefund(
    @FromStaff() staff: CurrentStaff,
    @FromActor() actor: Actor,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(createRefundRequestSchema)) body: CreateRefundRequest,
  ) {
    return this.refunds.create({ ...actor, id: staff.id }, id, body);
  }

  @Get('refund-requests')
  @StaffOnly({ permission: 'tickets.handle' })
  @ApiOkResponse({ schema: toOpenApi(listOf(refundRequestSchema)) })
  listRefundRequests(
    @Query(new ZodValidationPipe(requestQuerySchema)) query: { status: RefundRequestStatus },
  ) {
    return this.refunds.list(query.status);
  }

  @Post('refund-requests/:id/approve')
  @HttpCode(200)
  @StaffOnly({ permission: 'refunds.approve' })
  approveRefund(
    @FromStaff() staff: CurrentStaff,
    @FromActor() actor: Actor,
    @Param('id') id: string,
  ) {
    return this.refunds.approve({ ...actor, id: staff.id }, id);
  }

  @Post('refund-requests/:id/decline')
  @HttpCode(200)
  @StaffOnly({ permission: 'refunds.approve' })
  @ApiBody({ schema: toOpenApi(declineRefundSchema) })
  declineRefund(
    @FromStaff() staff: CurrentStaff,
    @FromActor() actor: Actor,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(declineRefundSchema)) body: { reason: string },
  ) {
    return this.refunds.decline({ ...actor, id: staff.id }, id, body.reason);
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
