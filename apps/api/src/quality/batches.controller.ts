import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  Inject,
  Param,
  Post,
  Put,
  Query,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBody, ApiOkResponse, ApiTags, ApiConsumes } from '@nestjs/swagger';
import {
  addResultSchema,
  batchInputsSchema,
  batchFilterSchema,
  batchLinksSchema,
  batchOverviewSchema,
  batchSchema,
  batchSummarySchema,
  correctBatchSchema,
  correctPackSchema,
  createBatchSchema,
  createPackSchema,
  dateSchema,
  decidePackSchema,
  holdPackSchema,
  linkPacksSchema,
  linkResultSchema,
  milkQualitySchema,
  orderPacksSchema,
  unlinkPacksSchema,
  usableMilkSchema,
  listOf,
  type AddResult,
  type BatchFilter,
  type BatchInputs,
  type CorrectBatch,
  type CorrectPack,
  type CreateBatch,
  type CreatePack,
  type DecidePack,
  type HoldPack,
  type LinkPacks,
  type UnlinkPacks,
} from '@freshfactory/contracts';
import { z } from 'zod';
import { FromStaff, StaffOnly, type CurrentStaff } from '../auth/access.js';
import { FromActor } from '../auth/actor.js';
import { toOpenApi } from '../common/to-open-api.js';
import { ZodValidationPipe } from '../common/zod-validation.pipe.js';
import { MAX_UPLOAD_BYTES } from '../files/clean-image.js';
import type { Actor } from '../staff/staff.service.js';
import { BatchesService } from './batches.service.js';
import { PackLinksService } from './pack-links.service.js';
import { ResultsService } from './results.service.js';

const linkDateSchema = z.object({ date: dateSchema });
/** A result can come with its report, or as plain JSON without one. */
const ReportUpload = FileInterceptor('file', {
  limits: { fileSize: MAX_UPLOAD_BYTES, files: 1, fields: 15 },
});

@ApiTags('Batches and quality')
@StaffOnly({ permission: 'batches.view' })
@Controller('admin')
export class BatchesController {
  constructor(
    @Inject(BatchesService) private readonly batches: BatchesService,
    @Inject(ResultsService) private readonly results: ResultsService,
    @Inject(PackLinksService) private readonly packLinks: PackLinksService,
  ) {}

  @Get('batches')
  @ApiOkResponse({ schema: toOpenApi(listOf(batchSummarySchema)) })
  list(@Query(new ZodValidationPipe(batchFilterSchema)) query: BatchFilter) {
    return this.batches.list(query);
  }

  @Get('batches/overview')
  @ApiOkResponse({ schema: toOpenApi(batchOverviewSchema) })
  overview() {
    return this.batches.overview();
  }

  @Get('batches/usable-milk')
  @ApiOkResponse({ schema: toOpenApi(usableMilkSchema) })
  usableMilk() {
    return this.batches.usableMilk();
  }

  @Get('batches/:id')
  @ApiOkResponse({ schema: toOpenApi(batchSchema) })
  get(@Param('id') id: string) {
    return this.batches.get(id);
  }

  @Post('batches')
  @StaffOnly({ permission: 'batches.record' })
  @ApiBody({ schema: toOpenApi(createBatchSchema) })
  @ApiOkResponse({ schema: toOpenApi(batchSchema) })
  create(
    @FromStaff() staff: CurrentStaff,
    @FromActor() actor: Actor,
    @Body(new ZodValidationPipe(createBatchSchema)) body: CreateBatch,
  ) {
    return this.batches.create({ ...actor, id: staff.id }, body);
  }

  @Put('batches/:id')
  @StaffOnly({ permission: 'batches.record' })
  @ApiBody({ schema: toOpenApi(correctBatchSchema) })
  @ApiOkResponse({ schema: toOpenApi(batchSchema) })
  correct(
    @FromStaff() staff: CurrentStaff,
    @FromActor() actor: Actor,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(correctBatchSchema)) body: CorrectBatch,
  ) {
    return this.batches.correct({ ...actor, id: staff.id }, id, body);
  }

  @Put('batches/:id/inputs')
  @StaffOnly({ permission: 'batches.record' })
  @ApiBody({ schema: toOpenApi(batchInputsSchema) })
  @ApiOkResponse({ schema: toOpenApi(batchSchema) })
  setInputs(
    @FromStaff() staff: CurrentStaff,
    @FromActor() actor: Actor,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(batchInputsSchema)) body: BatchInputs,
  ) {
    return this.batches.setInputs({ ...actor, id: staff.id }, id, body);
  }

  @Post('batches/:id/packs')
  @StaffOnly({ permission: 'batches.record' })
  @ApiBody({ schema: toOpenApi(createPackSchema) })
  @ApiOkResponse({ schema: toOpenApi(batchSchema) })
  addPacks(
    @FromStaff() staff: CurrentStaff,
    @FromActor() actor: Actor,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(createPackSchema)) body: CreatePack,
  ) {
    return this.batches.addPacks({ ...actor, id: staff.id }, id, body);
  }

  @Put('pack-batches/:id')
  @StaffOnly({ permission: 'batches.record' })
  @ApiBody({ schema: toOpenApi(correctPackSchema) })
  @ApiOkResponse({ schema: toOpenApi(batchSchema) })
  correctPacks(
    @FromStaff() staff: CurrentStaff,
    @FromActor() actor: Actor,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(correctPackSchema)) body: CorrectPack,
  ) {
    return this.batches.correctPacks({ ...actor, id: staff.id }, id, body);
  }

  @Post('pack-batches/:id/hold')
  @HttpCode(200)
  @StaffOnly({ permission: 'batches.record' })
  @ApiBody({ schema: toOpenApi(holdPackSchema) })
  @ApiOkResponse({ schema: toOpenApi(batchSchema) })
  hold(
    @FromStaff() staff: CurrentStaff,
    @FromActor() actor: Actor,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(holdPackSchema)) body: HoldPack,
  ) {
    return this.batches.hold({ ...actor, id: staff.id }, id, body);
  }

  @Post('pack-batches/:id/decision')
  @HttpCode(200)
  @StaffOnly({ permission: 'batches.release' })
  @ApiBody({ schema: toOpenApi(decidePackSchema) })
  @ApiOkResponse({ schema: toOpenApi(batchSchema) })
  decide(
    @FromStaff() staff: CurrentStaff,
    @FromActor() actor: Actor,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(decidePackSchema)) body: DecidePack,
  ) {
    return this.batches.decide({ ...actor, id: staff.id }, staff.role, id, body);
  }

  // ---- Test results ----

  @Get('collections/:id/quality')
  @ApiOkResponse({ schema: toOpenApi(milkQualitySchema) })
  milkQuality(@Param('id') id: string) {
    return this.results.ofMilk(id);
  }

  @Post('collections/:id/results')
  @HttpCode(204)
  @StaffOnly({ permission: 'milk.record' })
  @ApiConsumes('multipart/form-data', 'application/json')
  @UseInterceptors(ReportUpload)
  @ApiBody({ schema: toOpenApi(addResultSchema) })
  addMilkResult(
    @FromStaff() staff: CurrentStaff,
    @FromActor() actor: Actor,
    @Param('id') id: string,
    @UploadedFile() file: Express.Multer.File | undefined,
    @Body(new ZodValidationPipe(addResultSchema)) body: AddResult,
  ) {
    return this.results.add({ ...actor, id: staff.id }, { collectionId: id }, body, file?.buffer);
  }

  @Post('batches/:id/results')
  @HttpCode(204)
  @StaffOnly({ permission: 'batches.record' })
  @ApiConsumes('multipart/form-data', 'application/json')
  @UseInterceptors(ReportUpload)
  @ApiBody({ schema: toOpenApi(addResultSchema) })
  addBatchResult(
    @FromStaff() staff: CurrentStaff,
    @FromActor() actor: Actor,
    @Param('id') id: string,
    @UploadedFile() file: Express.Multer.File | undefined,
    @Body(new ZodValidationPipe(addResultSchema)) body: AddResult,
  ) {
    return this.results.add({ ...actor, id: staff.id }, { batchId: id }, body, file?.buffer);
  }

  @Get('quality-results/:id/report')
  @Header('cache-control', 'private, no-store')
  @Header('x-content-type-options', 'nosniff')
  @ApiOkResponse({ content: { 'image/webp': {}, 'application/pdf': {} } })
  report(@Param('id') id: string) {
    return this.results.readReport(id);
  }

  // ---- Packs in orders ----

  @Get('batch-links')
  @StaffOnly({ permission: 'batches.link' })
  @ApiOkResponse({ schema: toOpenApi(batchLinksSchema) })
  links(@Query(new ZodValidationPipe(linkDateSchema)) query: { date: string }) {
    return this.packLinks.ofDate(query.date);
  }

  @Post('batch-links')
  @HttpCode(200)
  @StaffOnly({ permission: 'batches.link' })
  @ApiBody({ schema: toOpenApi(linkPacksSchema) })
  @ApiOkResponse({ schema: toOpenApi(linkResultSchema) })
  link(
    @FromStaff() staff: CurrentStaff,
    @FromActor() actor: Actor,
    @Body(new ZodValidationPipe(linkPacksSchema)) body: LinkPacks,
  ) {
    return this.packLinks.link({ ...actor, id: staff.id }, body);
  }

  @Post('batch-links/remove')
  @HttpCode(204)
  @StaffOnly({ permission: 'batches.link' })
  @ApiBody({ schema: toOpenApi(unlinkPacksSchema) })
  unlink(
    @FromStaff() staff: CurrentStaff,
    @FromActor() actor: Actor,
    @Body(new ZodValidationPipe(unlinkPacksSchema)) body: UnlinkPacks,
  ) {
    return this.packLinks.unlink({ ...actor, id: staff.id }, body);
  }

  @Get('orders/:id/packs')
  @ApiOkResponse({ schema: toOpenApi(orderPacksSchema) })
  orderPacks(@Param('id') id: string) {
    return this.packLinks.ofOrder(id);
  }
}
