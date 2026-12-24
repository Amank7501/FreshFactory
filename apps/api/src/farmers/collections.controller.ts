import { Body, Controller, Get, HttpCode, Inject, Param, Post, Put, Query } from '@nestjs/common';
import { ApiBody, ApiCreatedResponse, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import {
  collectionFilterSchema,
  collectionSchema,
  collectionSettingsSchema,
  collectionSummarySchema,
  correctCollectionSchema,
  createCollectionSchema,
  decideCollectionSchema,
  listOf,
  milkOverviewSchema,
  milkRangeSchema,
  milkSummarySchema,
  type CollectionFilter,
  type CollectionSettings,
  type CorrectCollection,
  type CreateCollection,
  type DecideCollection,
  type MilkRange,
} from '@freshfactory/contracts';
import { FromStaff, StaffOnly, type CurrentStaff } from '../auth/access.js';
import { FromActor } from '../auth/actor.js';
import { toOpenApi } from '../common/to-open-api.js';
import { ZodValidationPipe } from '../common/zod-validation.pipe.js';
import { SettingsService } from '../settings/settings.service.js';
import type { Actor } from '../staff/staff.service.js';
import { CollectionsService } from './collections.service.js';

@ApiTags('Milk collection')
@StaffOnly({ permission: 'farmers.view' })
@Controller('admin')
export class CollectionsController {
  constructor(
    @Inject(CollectionsService) private readonly collections: CollectionsService,
    @Inject(SettingsService) private readonly settings: SettingsService,
  ) {}

  @Get('collections')
  @ApiOkResponse({ schema: toOpenApi(listOf(collectionSummarySchema)) })
  list(@Query(new ZodValidationPipe(collectionFilterSchema)) filter: CollectionFilter) {
    return this.collections.list(filter);
  }

  @Get('collections/summary')
  @ApiOkResponse({ schema: toOpenApi(milkSummarySchema) })
  summary(@Query(new ZodValidationPipe(milkRangeSchema)) range: MilkRange) {
    return this.collections.summary(range);
  }

  @Get('collections/overview')
  @ApiOkResponse({ schema: toOpenApi(milkOverviewSchema) })
  overview(@FromStaff() staff: CurrentStaff) {
    return this.collections.overview(staff.role);
  }

  @Get('collections/:id')
  @ApiOkResponse({ schema: toOpenApi(collectionSchema) })
  get(@Param('id') id: string) {
    return this.collections.get(id);
  }

  @Post('collections')
  @StaffOnly({ permission: 'milk.record' })
  @ApiBody({ schema: toOpenApi(createCollectionSchema) })
  @ApiCreatedResponse({ schema: toOpenApi(collectionSchema) })
  create(
    @FromStaff() staff: CurrentStaff,
    @FromActor() actor: Actor,
    @Body(new ZodValidationPipe(createCollectionSchema)) body: CreateCollection,
  ) {
    return this.collections.create({ ...actor, id: staff.id }, body);
  }

  @Put('collections/:id')
  @StaffOnly({ permission: 'milk.record' })
  @ApiBody({ schema: toOpenApi(correctCollectionSchema) })
  @ApiOkResponse({ schema: toOpenApi(collectionSchema) })
  correct(
    @FromStaff() staff: CurrentStaff,
    @FromActor() actor: Actor,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(correctCollectionSchema)) body: CorrectCollection,
  ) {
    return this.collections.correct({ ...actor, id: staff.id }, id, body);
  }

  @Post('collections/:id/decision')
  @HttpCode(200)
  @StaffOnly({ permission: 'milk.decide' })
  @ApiBody({ schema: toOpenApi(decideCollectionSchema) })
  @ApiOkResponse({ schema: toOpenApi(collectionSchema) })
  decide(
    @FromStaff() staff: CurrentStaff,
    @FromActor() actor: Actor,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(decideCollectionSchema)) body: DecideCollection,
  ) {
    return this.collections.decide({ ...actor, id: staff.id }, id, body);
  }

  @Get('collection-settings')
  @ApiOkResponse({ schema: toOpenApi(collectionSettingsSchema) })
  getSettings() {
    return this.settings.getCollection();
  }

  @Put('collection-settings')
  @StaffOnly({ permission: 'settlements.approve' })
  @ApiBody({ schema: toOpenApi(collectionSettingsSchema) })
  @ApiOkResponse({ schema: toOpenApi(collectionSettingsSchema) })
  updateSettings(
    @FromActor() actor: Actor,
    @Body(new ZodValidationPipe(collectionSettingsSchema)) body: CollectionSettings,
  ) {
    return this.settings.updateCollection(actor, body);
  }
}
