import { Body, Controller, Get, HttpCode, Inject, Param, Patch, Post, Req } from '@nestjs/common';
import { ApiBody, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import {
  listOf,
  resetTwoFactorSchema,
  staffSchema,
  updateStaffSchema,
  type UpdateStaff,
} from '@freshfactory/contracts';
import type { Request } from 'express';
import { FromStaff, StaffOnly, type CurrentStaff } from '../auth/access.js';
import { toOpenApi } from '../common/to-open-api.js';
import { ZodValidationPipe } from '../common/zod-validation.pipe.js';
import { StaffService } from './staff.service.js';

@ApiTags('Staff')
@StaffOnly({ permission: 'staff.manage' })
@Controller('staff')
export class StaffController {
  constructor(@Inject(StaffService) private readonly staff: StaffService) {}

  @Get('me')
  @StaffOnly({ allowWithoutTwoFactor: true })
  @ApiOkResponse({ schema: toOpenApi(staffSchema) })
  me(@FromStaff() staff: CurrentStaff) {
    return staff;
  }

  @Get()
  @ApiOkResponse({ schema: toOpenApi(listOf(staffSchema)) })
  list() {
    return this.staff.list();
  }

  @Patch(':id')
  @ApiBody({ schema: toOpenApi(updateStaffSchema) })
  @ApiOkResponse({ schema: toOpenApi(staffSchema) })
  update(
    @FromStaff() actor: CurrentStaff,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(updateStaffSchema)) body: UpdateStaff,
    @Req() request: Request,
  ) {
    return this.staff.update({ id: actor.id, requestId: String(request.id) }, id, body);
  }

  @Post(':id/reset-2fa')
  @HttpCode(200)
  @ApiBody({ schema: toOpenApi(resetTwoFactorSchema) })
  @ApiOkResponse({ schema: toOpenApi(staffSchema) })
  resetTwoFactor(
    @FromStaff() actor: CurrentStaff,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(resetTwoFactorSchema)) body: { reason: string },
    @Req() request: Request,
  ) {
    return this.staff.resetTwoFactor(
      { id: actor.id, requestId: String(request.id) },
      id,
      body.reason,
    );
  }
}
