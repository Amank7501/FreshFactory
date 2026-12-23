import { Body, Controller, Get, Inject, Post, Query } from '@nestjs/common';
import { ApiBody, ApiCreatedResponse, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import {
  confirmSupplySchema,
  dateSchema,
  demandSchema,
  type ConfirmSupply,
} from '@freshfactory/contracts';
import { z } from 'zod';
import { FromStaff, StaffOnly, type CurrentStaff } from '../auth/access.js';
import { FromActor } from '../auth/actor.js';
import { toOpenApi } from '../common/to-open-api.js';
import { ZodValidationPipe } from '../common/zod-validation.pipe.js';
import type { Actor } from '../staff/staff.service.js';
import { SupplyService } from './supply.service.js';

const querySchema = z.object({ date: dateSchema });

@ApiTags('Supply planning')
@StaffOnly({ permission: 'supply.plan' })
@Controller('admin')
export class SupplyController {
  constructor(@Inject(SupplyService) private readonly supply: SupplyService) {}

  @Get('demand')
  @ApiOkResponse({ schema: toOpenApi(demandSchema) })
  demand(@Query(new ZodValidationPipe(querySchema)) { date }: { date: string }) {
    return this.supply.demand(date);
  }

  @Post('supply-plans')
  @ApiBody({ schema: toOpenApi(confirmSupplySchema) })
  @ApiCreatedResponse({ schema: toOpenApi(demandSchema) })
  confirm(
    @FromStaff() staff: CurrentStaff,
    @FromActor() actor: Actor,
    @Body(new ZodValidationPipe(confirmSupplySchema)) body: ConfirmSupply,
  ) {
    return this.supply.confirm({ ...actor, id: staff.id }, body);
  }
}
