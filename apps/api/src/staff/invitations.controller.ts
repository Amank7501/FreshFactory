import { Body, Controller, Delete, Get, HttpCode, Inject, Param, Post, Req } from '@nestjs/common';
import { ApiBody, ApiCreatedResponse, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import {
  acceptInvitationSchema,
  createInvitationSchema,
  invitationPreviewSchema,
  invitationSchema,
  invitationTokenSchema,
  listOf,
  type AcceptInvitation,
  type CreateInvitation,
  type Invitation,
} from '@freshfactory/contracts';
import type { Request } from 'express';
import { FromStaff, Public, StaffOnly, type CurrentStaff } from '../auth/access.js';
import { toOpenApi } from '../common/to-open-api.js';
import { ZodValidationPipe } from '../common/zod-validation.pipe.js';
import { InvitationsService } from './invitations.service.js';

@ApiTags('Staff invitations')
@StaffOnly({ permission: 'staff.manage' })
@Controller('staff-invitations')
export class InvitationsController {
  constructor(@Inject(InvitationsService) private readonly invitations: InvitationsService) {}

  @Get()
  @ApiOkResponse({ schema: toOpenApi(listOf(invitationSchema)) })
  list() {
    return this.invitations.list();
  }

  @Post()
  @ApiBody({ schema: toOpenApi(createInvitationSchema) })
  @ApiCreatedResponse({ schema: toOpenApi(invitationSchema) })
  async create(
    @FromStaff() actor: CurrentStaff,
    @Body(new ZodValidationPipe(createInvitationSchema)) body: CreateInvitation,
    @Req() request: Request,
  ): Promise<Invitation> {
    // The link goes only to the invited person's inbox, never back to the inviter.
    const { id, email, role, expiresAt } = await this.invitations.create(
      { id: actor.id, requestId: String(request.id) },
      body,
    );
    return { id, email, role, expiresAt };
  }

  @Delete(':id')
  @HttpCode(204)
  revoke(@FromStaff() actor: CurrentStaff, @Param('id') id: string, @Req() request: Request) {
    return this.invitations.revoke({ id: actor.id, requestId: String(request.id) }, id);
  }

  @Post('preview')
  @Public()
  @HttpCode(200)
  @ApiBody({ schema: toOpenApi(invitationTokenSchema) })
  @ApiOkResponse({ schema: toOpenApi(invitationPreviewSchema) })
  preview(@Body(new ZodValidationPipe(invitationTokenSchema)) body: { token: string }) {
    return this.invitations.preview(body.token);
  }

  @Post('accept')
  @Public()
  @HttpCode(204)
  @ApiBody({ schema: toOpenApi(acceptInvitationSchema) })
  accept(
    @Body(new ZodValidationPipe(acceptInvitationSchema)) body: AcceptInvitation,
    @Req() request: Request,
  ) {
    return this.invitations.accept(body, String(request.id));
  }
}
