import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Inject,
  Param,
  Post,
  Query,
} from '@nestjs/common';
import { ApiBody, ApiCreatedResponse, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import {
  approveSettlementSchema,
  createSettlementSchema,
  listOf,
  paySettlementSchema,
  settlementAdjustmentSchema,
  settlementFilterSchema,
  settlementSchema,
  settlementSummarySchema,
  type ApproveSettlement,
  type CreateSettlement,
  type PaySettlement,
  type SettlementAdjustment,
  type SettlementFilter,
} from '@freshfactory/contracts';
import { FromStaff, StaffOnly, type CurrentStaff } from '../auth/access.js';
import { FromActor } from '../auth/actor.js';
import { toOpenApi } from '../common/to-open-api.js';
import { ZodValidationPipe } from '../common/zod-validation.pipe.js';
import type { Actor } from '../staff/staff.service.js';
import { SettlementsService } from './settlements.service.js';

@ApiTags('Farmer settlements')
@StaffOnly({ permission: 'settlements.prepare' })
@Controller('admin/settlements')
export class SettlementsController {
  constructor(@Inject(SettlementsService) private readonly settlements: SettlementsService) {}

  @Get()
  @ApiOkResponse({ schema: toOpenApi(listOf(settlementSummarySchema)) })
  list(@Query(new ZodValidationPipe(settlementFilterSchema)) filter: SettlementFilter) {
    return this.settlements.list(filter);
  }

  @Get(':id')
  @ApiOkResponse({ schema: toOpenApi(settlementSchema) })
  get(@Param('id') id: string) {
    return this.settlements.get(id);
  }

  @Post()
  @ApiBody({ schema: toOpenApi(createSettlementSchema) })
  @ApiCreatedResponse({ schema: toOpenApi(settlementSchema) })
  create(
    @FromStaff() staff: CurrentStaff,
    @FromActor() actor: Actor,
    @Body(new ZodValidationPipe(createSettlementSchema)) body: CreateSettlement,
  ) {
    return this.settlements.create({ ...actor, id: staff.id }, body);
  }

  @Delete(':id')
  @HttpCode(204)
  remove(@FromStaff() staff: CurrentStaff, @FromActor() actor: Actor, @Param('id') id: string) {
    return this.settlements.remove({ ...actor, id: staff.id }, id);
  }

  @Post(':id/adjustments')
  @ApiBody({ schema: toOpenApi(settlementAdjustmentSchema) })
  @ApiCreatedResponse({ schema: toOpenApi(settlementSchema) })
  addAdjustment(
    @FromStaff() staff: CurrentStaff,
    @FromActor() actor: Actor,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(settlementAdjustmentSchema)) body: SettlementAdjustment,
  ) {
    return this.settlements.addAdjustment({ ...actor, id: staff.id }, id, body);
  }

  @Delete(':id/adjustments/:adjustmentId')
  @ApiOkResponse({ schema: toOpenApi(settlementSchema) })
  removeAdjustment(
    @FromStaff() staff: CurrentStaff,
    @FromActor() actor: Actor,
    @Param('id') id: string,
    @Param('adjustmentId') adjustmentId: string,
  ) {
    return this.settlements.removeAdjustment({ ...actor, id: staff.id }, id, adjustmentId);
  }

  @Post(':id/approve')
  @HttpCode(200)
  @StaffOnly({ permission: 'settlements.approve' })
  @ApiBody({ schema: toOpenApi(approveSettlementSchema) })
  @ApiOkResponse({ schema: toOpenApi(settlementSchema) })
  approve(
    @FromStaff() staff: CurrentStaff,
    @FromActor() actor: Actor,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(approveSettlementSchema)) body: ApproveSettlement,
  ) {
    return this.settlements.approve({ ...actor, id: staff.id }, id, body);
  }

  @Post(':id/pay')
  @HttpCode(200)
  @StaffOnly({ permission: 'settlements.approve' })
  @ApiBody({ schema: toOpenApi(paySettlementSchema) })
  @ApiOkResponse({ schema: toOpenApi(settlementSchema) })
  pay(
    @FromStaff() staff: CurrentStaff,
    @FromActor() actor: Actor,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(paySettlementSchema)) body: PaySettlement,
  ) {
    return this.settlements.pay({ ...actor, id: staff.id }, id, body);
  }
}
