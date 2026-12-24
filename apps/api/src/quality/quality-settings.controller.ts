import { Body, Controller, Get, HttpCode, Inject, Param, Post, Put } from '@nestjs/common';
import { ApiBody, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import {
  createTestSchema,
  processorInputSchema,
  processRuleSchema,
  qualitySettingsSchema,
  updateTestSchema,
  type CreateTest,
  type ProcessorInput,
  type ProcessRule,
  type UpdateTest,
} from '@freshfactory/contracts';
import { StaffOnly } from '../auth/access.js';
import { FromActor } from '../auth/actor.js';
import { toOpenApi } from '../common/to-open-api.js';
import { ZodValidationPipe } from '../common/zod-validation.pipe.js';
import type { Actor } from '../staff/staff.service.js';
import { QualitySettingsService } from './quality-settings.service.js';

@ApiTags('Quality settings')
@StaffOnly({ permission: 'quality.manage' })
@Controller('admin')
export class QualitySettingsController {
  constructor(@Inject(QualitySettingsService) private readonly settings: QualitySettingsService) {}

  @Get('quality-settings')
  @StaffOnly({ permission: 'batches.view' })
  @ApiOkResponse({ schema: toOpenApi(qualitySettingsSchema) })
  get() {
    return this.settings.get();
  }

  @Post('quality-tests')
  @HttpCode(204)
  @ApiBody({ schema: toOpenApi(createTestSchema) })
  createTest(
    @FromActor() actor: Actor,
    @Body(new ZodValidationPipe(createTestSchema)) body: CreateTest,
  ) {
    return this.settings.createTest(actor, body);
  }

  @Put('quality-tests/:id')
  @HttpCode(204)
  @ApiBody({ schema: toOpenApi(updateTestSchema) })
  updateTest(
    @FromActor() actor: Actor,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(updateTestSchema)) body: UpdateTest,
  ) {
    return this.settings.updateTest(actor, id, body);
  }

  @Post('processors')
  @HttpCode(204)
  @ApiBody({ schema: toOpenApi(processorInputSchema) })
  createProcessor(
    @FromActor() actor: Actor,
    @Body(new ZodValidationPipe(processorInputSchema)) body: ProcessorInput,
  ) {
    return this.settings.createProcessor(actor, body);
  }

  @Put('processors/:id')
  @HttpCode(204)
  @ApiBody({ schema: toOpenApi(processorInputSchema) })
  updateProcessor(
    @FromActor() actor: Actor,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(processorInputSchema)) body: ProcessorInput,
  ) {
    return this.settings.updateProcessor(actor, id, body);
  }

  @Put('process-rules/:productId')
  @HttpCode(204)
  @ApiBody({ schema: toOpenApi(processRuleSchema) })
  setRule(
    @FromActor() actor: Actor,
    @Param('productId') productId: string,
    @Body(new ZodValidationPipe(processRuleSchema)) body: ProcessRule,
  ) {
    return this.settings.setRule(actor, productId, body);
  }
}
