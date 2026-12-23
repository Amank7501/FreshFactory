import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  Inject,
  Param,
  Patch,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import { ApiBody, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import {
  adminTicketMessageSchema,
  adminTicketSchema,
  adminTicketSummarySchema,
  listOf,
  solveTicketSchema,
  supportSettingsSchema,
  ticketOwnersSchema,
  updateTicketSchema,
  type AdminTicketMessage,
  type SolveTicket,
  type SupportSettings,
  type UpdateTicket,
} from '@freshfactory/contracts';
import { z } from 'zod';
import { FromStaff, StaffOnly, type CurrentStaff } from '../auth/access.js';
import { FromActor } from '../auth/actor.js';
import { toOpenApi } from '../common/to-open-api.js';
import { ZodValidationPipe } from '../common/zod-validation.pipe.js';
import { SettingsService } from '../settings/settings.service.js';
import type { Actor } from '../staff/staff.service.js';
import { AdminTicketsService } from './admin-tickets.service.js';
import { TicketPhotosService } from './ticket-photos.service.js';

const querySchema = z.object({
  solved: z.stringbool().default(false),
  mine: z.stringbool().default(false),
  cursor: z.uuid().optional(),
});

@ApiTags('Support management')
@StaffOnly({ permission: 'tickets.handle' })
@Controller('admin')
export class AdminTicketsController {
  constructor(
    @Inject(AdminTicketsService) private readonly tickets: AdminTicketsService,
    @Inject(TicketPhotosService) private readonly photos: TicketPhotosService,
    @Inject(SettingsService) private readonly settings: SettingsService,
  ) {}

  @Get('tickets')
  @ApiOkResponse({ schema: toOpenApi(listOf(adminTicketSummarySchema)) })
  list(
    @FromStaff() staff: CurrentStaff,
    @Query(new ZodValidationPipe(querySchema)) query: z.infer<typeof querySchema>,
  ) {
    return this.tickets.list(staff.id, query);
  }

  @Get('ticket-owners')
  @ApiOkResponse({ schema: toOpenApi(ticketOwnersSchema) })
  owners() {
    return this.tickets.owners();
  }

  @Get('tickets/:id')
  @ApiOkResponse({ schema: toOpenApi(adminTicketSchema) })
  get(@Param('id') id: string) {
    return this.tickets.get(id);
  }

  @Patch('tickets/:id')
  @ApiBody({ schema: toOpenApi(updateTicketSchema) })
  update(
    @FromStaff() staff: CurrentStaff,
    @FromActor() actor: Actor,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(updateTicketSchema)) body: UpdateTicket,
  ) {
    return this.tickets.update({ ...actor, id: staff.id }, id, body);
  }

  @Post('tickets/:id/messages')
  @ApiBody({ schema: toOpenApi(adminTicketMessageSchema) })
  addMessage(
    @FromStaff() staff: CurrentStaff,
    @FromActor() actor: Actor,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(adminTicketMessageSchema)) body: AdminTicketMessage,
  ) {
    return this.tickets.addMessage({ ...actor, id: staff.id }, id, body);
  }

  @Post('tickets/:id/solve')
  @HttpCode(200)
  @ApiBody({ schema: toOpenApi(solveTicketSchema) })
  solve(
    @FromStaff() staff: CurrentStaff,
    @FromActor() actor: Actor,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(solveTicketSchema)) body: SolveTicket,
  ) {
    return this.tickets.solve({ ...actor, id: staff.id }, id, body);
  }

  @Get('tickets/:id/photos/:photoId')
  @Header('cache-control', 'private, no-store')
  @Header('x-content-type-options', 'nosniff')
  @ApiOkResponse({ content: { 'image/webp': {} } })
  photo(@Param('id') ticketId: string, @Param('photoId') id: string) {
    return this.photos.read({ id, ticketId });
  }

  @Get('support-settings')
  @StaffOnly({ permission: 'orders.settings' })
  @ApiOkResponse({ schema: toOpenApi(supportSettingsSchema) })
  getSettings() {
    return this.settings.getSupport();
  }

  @Put('support-settings')
  @StaffOnly({ permission: 'orders.settings' })
  @ApiBody({ schema: toOpenApi(supportSettingsSchema) })
  updateSettings(
    @FromActor() actor: Actor,
    @Body(new ZodValidationPipe(supportSettingsSchema)) body: SupportSettings,
  ) {
    return this.settings.updateSupport(actor, body);
  }
}
