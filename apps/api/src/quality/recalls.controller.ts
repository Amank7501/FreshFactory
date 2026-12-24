import { Body, Controller, Get, HttpCode, Inject, Param, Post, Put, Query } from '@nestjs/common';
import { ApiBody, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import {
  closeRecallSchema,
  countRecallSchema,
  recallMessageSchema,
  recallNoteSchema,
  recallSchema,
  recallSummarySchema,
  startRecallSchema,
  traceQuerySchema,
  traceSchema,
  listOf,
  type CloseRecall,
  type CountRecall,
  type RecallMessage,
  type RecallNote,
  type StartRecall,
  type TraceQuery,
} from '@freshfactory/contracts';

import { FromStaff, StaffOnly, type CurrentStaff } from '../auth/access.js';
import { FromActor } from '../auth/actor.js';
import { toOpenApi } from '../common/to-open-api.js';
import { ZodValidationPipe } from '../common/zod-validation.pipe.js';
import type { Actor } from '../staff/staff.service.js';
import { RecallsService } from './recalls.service.js';
import { TraceService } from './trace.service.js';

@ApiTags('Tracing and recalls')
@StaffOnly({ permission: 'batches.view' })
@Controller('admin')
export class RecallsController {
  constructor(
    @Inject(TraceService) private readonly trace: TraceService,
    @Inject(RecallsService) private readonly recalls: RecallsService,
  ) {}

  @Get('trace')
  @ApiOkResponse({ schema: toOpenApi(traceSchema) })
  find(
    @FromStaff() staff: CurrentStaff,
    @Query(new ZodValidationPipe(traceQuerySchema)) query: TraceQuery,
  ) {
    return this.trace.find(query.number, staff.role);
  }

  @Get('recalls')
  @ApiOkResponse({ schema: toOpenApi(listOf(recallSummarySchema)) })
  list() {
    return this.recalls.list();
  }

  @Get('recalls/:id')
  @ApiOkResponse({ schema: toOpenApi(recallSchema) })
  get(@FromStaff() staff: CurrentStaff, @Param('id') id: string) {
    return this.recalls.get(id, staff.role);
  }

  @Post('recalls')
  @StaffOnly({ permission: 'batches.record' })
  @ApiBody({ schema: toOpenApi(startRecallSchema) })
  @ApiOkResponse({ schema: toOpenApi(recallSchema) })
  start(
    @FromStaff() staff: CurrentStaff,
    @FromActor() actor: Actor,
    @Body(new ZodValidationPipe(startRecallSchema)) body: StartRecall,
  ) {
    return this.recalls.start({ ...actor, id: staff.id }, staff.role, body);
  }

  @Post('recalls/:id/notes')
  @HttpCode(204)
  @StaffOnly({ permission: 'batches.record' })
  @ApiBody({ schema: toOpenApi(recallNoteSchema) })
  note(
    @FromStaff() staff: CurrentStaff,
    @FromActor() actor: Actor,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(recallNoteSchema)) body: RecallNote,
  ) {
    return this.recalls.note({ ...actor, id: staff.id }, id, body);
  }

  @Put('recalls/:id/packs/:packBatchId')
  @HttpCode(204)
  @StaffOnly({ permission: 'batches.record' })
  @ApiBody({ schema: toOpenApi(countRecallSchema) })
  count(
    @FromStaff() staff: CurrentStaff,
    @FromActor() actor: Actor,
    @Param('id') id: string,
    @Param('packBatchId') packBatchId: string,
    @Body(new ZodValidationPipe(countRecallSchema)) body: CountRecall,
  ) {
    return this.recalls.count({ ...actor, id: staff.id }, id, packBatchId, body);
  }

  @Post('recalls/:id/messages')
  @HttpCode(204)
  @StaffOnly({ permission: 'recalls.close' })
  @ApiBody({ schema: toOpenApi(recallMessageSchema) })
  message(
    @FromStaff() staff: CurrentStaff,
    @FromActor() actor: Actor,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(recallMessageSchema)) body: RecallMessage,
  ) {
    return this.recalls.message({ ...actor, id: staff.id }, id, body);
  }

  @Post('recalls/:id/close')
  @HttpCode(204)
  @StaffOnly({ permission: 'recalls.close' })
  @ApiBody({ schema: toOpenApi(closeRecallSchema) })
  close(
    @FromStaff() staff: CurrentStaff,
    @FromActor() actor: Actor,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(closeRecallSchema)) body: CloseRecall,
  ) {
    return this.recalls.close({ ...actor, id: staff.id }, id, body);
  }
}
