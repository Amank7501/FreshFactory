import { Body, Controller, Get, HttpCode, Inject, Param, Post, Query } from '@nestjs/common';
import { ApiBody, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import {
  adjustBalanceSchema,
  adminRequestReturnSchema,
  approveReturnSchema,
  balanceReturnSchema,
  balanceReturnStatusSchema,
  balanceSchema,
  listOf,
  planReasonSchema,
  type AdjustBalance,
  type AdminRequestReturn,
  type ApproveReturn,
  type BalanceReturnStatus,
} from '@freshfactory/contracts';
import { z } from 'zod';
import { FromStaff, StaffOnly, type CurrentStaff } from '../auth/access.js';
import { FromActor } from '../auth/actor.js';
import { toOpenApi } from '../common/to-open-api.js';
import { ZodValidationPipe } from '../common/zod-validation.pipe.js';
import type { Actor } from '../staff/staff.service.js';
import { BalanceService } from './balance.service.js';

const querySchema = z.object({ status: balanceReturnStatusSchema.default('PENDING') });

@ApiTags('Balance management')
@StaffOnly({ permission: 'refunds.approve' })
@Controller('admin')
export class AdminBalanceController {
  constructor(@Inject(BalanceService) private readonly balance: BalanceService) {}

  @Get('customers/:id/balance')
  @StaffOnly({ permission: 'customer.view' })
  @ApiOkResponse({ schema: toOpenApi(balanceSchema) })
  get(@Param('id') id: string) {
    return this.balance.get(id);
  }

  @Post('customers/:id/balance/adjustments')
  @StaffOnly({ permission: 'balance.adjust' })
  @ApiBody({ schema: toOpenApi(adjustBalanceSchema) })
  adjust(
    @FromStaff() staff: CurrentStaff,
    @FromActor() actor: Actor,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(adjustBalanceSchema)) body: AdjustBalance,
  ) {
    return this.balance.adjust({ ...actor, id: staff.id }, id, body);
  }

  @Post('customers/:id/balance/returns')
  @StaffOnly({ permission: 'tickets.handle' })
  @ApiBody({ schema: toOpenApi(adminRequestReturnSchema) })
  async requestReturn(
    @FromStaff() staff: CurrentStaff,
    @FromActor() actor: Actor,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(adminRequestReturnSchema))
    { amountPaise, reason }: AdminRequestReturn,
  ) {
    await this.balance.requestReturn(id, amountPaise, {
      staff: { ...actor, id: staff.id },
      reason,
    });
    return this.balance.get(id);
  }

  @Get('balance-returns')
  @StaffOnly({ permission: 'tickets.handle' })
  @ApiOkResponse({ schema: toOpenApi(listOf(balanceReturnSchema)) })
  list(@Query(new ZodValidationPipe(querySchema)) { status }: { status: BalanceReturnStatus }) {
    return this.balance.listReturns(status);
  }

  @Post('balance-returns/:id/approve')
  @HttpCode(200)
  @ApiBody({ schema: toOpenApi(approveReturnSchema) })
  approve(
    @FromStaff() staff: CurrentStaff,
    @FromActor() actor: Actor,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(approveReturnSchema)) { transferReference }: ApproveReturn,
  ) {
    return this.balance.approveReturn({ ...actor, id: staff.id }, id, transferReference);
  }

  @Post('balance-returns/:id/decline')
  @HttpCode(200)
  @ApiBody({ schema: toOpenApi(planReasonSchema) })
  decline(
    @FromStaff() staff: CurrentStaff,
    @FromActor() actor: Actor,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(planReasonSchema)) { reason }: { reason: string },
  ) {
    return this.balance.declineReturn({ ...actor, id: staff.id }, id, reason);
  }
}
