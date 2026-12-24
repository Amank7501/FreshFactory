import { Body, Controller, Get, HttpCode, Inject, Param, Post, Put, Query } from '@nestjs/common';
import { ApiBody, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import {
  bulkStockSchema,
  changeStockSchema,
  fillOrdersSchema,
  fillResultSchema,
  materialInputSchema,
  materialsSchema,
  movePacksSchema,
  packStockSchema,
  productionPlanSchema,
  receiveMaterialSchema,
  recipeInputSchema,
  recipesSchema,
  stockChangesSchema,
  stockOverviewSchema,
  stockRangeSchema,
  stockSettingsSchema,
  storagePlaceInputSchema,
  updateMaterialSchema,
  type ChangeStock,
  type FillOrders,
  type MaterialInput,
  type MovePacks,
  type ReceiveMaterial,
  type RecipeInput,
  type StockRange,
  type StockSettings,
  type StoragePlaceInput,
  type UpdateMaterial,
} from '@freshfactory/contracts';
import { FromStaff, StaffOnly, type CurrentStaff } from '../auth/access.js';
import { FromActor } from '../auth/actor.js';
import { toOpenApi } from '../common/to-open-api.js';
import { ZodValidationPipe } from '../common/zod-validation.pipe.js';
import { PackLinksService } from '../quality/pack-links.service.js';
import { SettingsService } from '../settings/settings.service.js';
import type { Actor } from '../staff/staff.service.js';
import { MaterialsService } from './materials.service.js';
import { ProductionService } from './production.service.js';
import { StockService } from './stock.service.js';

@ApiTags('Stock')
@StaffOnly({ permission: 'batches.view' })
@Controller('admin')
export class StockController {
  constructor(
    @Inject(StockService) private readonly stock: StockService,
    @Inject(MaterialsService) private readonly materials: MaterialsService,
    @Inject(ProductionService) private readonly production: ProductionService,
    @Inject(PackLinksService) private readonly packLinks: PackLinksService,
    @Inject(SettingsService) private readonly settings: SettingsService,
  ) {}

  @Get('stock/packs')
  @ApiOkResponse({ schema: toOpenApi(packStockSchema) })
  packs() {
    return this.stock.packs();
  }

  @Get('stock/bulk')
  @ApiOkResponse({ schema: toOpenApi(bulkStockSchema) })
  bulk() {
    return this.stock.bulk();
  }

  @Get('stock/overview')
  @ApiOkResponse({ schema: toOpenApi(stockOverviewSchema) })
  overview() {
    return this.production.overview();
  }

  @Get('stock/plan')
  @ApiOkResponse({ schema: toOpenApi(productionPlanSchema) })
  plan() {
    return this.production.plan();
  }

  @Get('stock/changes')
  @ApiOkResponse({ schema: toOpenApi(stockChangesSchema) })
  changes(@Query(new ZodValidationPipe(stockRangeSchema)) range: StockRange) {
    return this.stock.changes(range);
  }

  @Post('stock/changes')
  @HttpCode(204)
  @StaffOnly({ permission: 'batches.record' })
  @ApiBody({ schema: toOpenApi(changeStockSchema) })
  change(
    @FromStaff() staff: CurrentStaff,
    @FromActor() actor: Actor,
    @Body(new ZodValidationPipe(changeStockSchema)) body: ChangeStock,
  ) {
    return this.stock.change({ ...actor, id: staff.id }, body);
  }

  @Post('stock/fill-orders')
  @HttpCode(200)
  @StaffOnly({ permission: 'batches.link' })
  @ApiBody({ schema: toOpenApi(fillOrdersSchema) })
  @ApiOkResponse({ schema: toOpenApi(fillResultSchema) })
  fillOrders(
    @FromStaff() staff: CurrentStaff,
    @FromActor() actor: Actor,
    @Body(new ZodValidationPipe(fillOrdersSchema)) body: FillOrders,
  ) {
    return this.packLinks.fill({ ...actor, id: staff.id }, body);
  }

  @Put('stock/packs/:id/place')
  @HttpCode(204)
  @StaffOnly({ permission: 'batches.record' })
  @ApiBody({ schema: toOpenApi(movePacksSchema) })
  movePacks(
    @FromStaff() staff: CurrentStaff,
    @FromActor() actor: Actor,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(movePacksSchema)) body: MovePacks,
  ) {
    return this.stock.movePacks({ ...actor, id: staff.id }, id, body);
  }

  @Put('stock/settings')
  @StaffOnly({ permission: 'stock.manage' })
  @ApiBody({ schema: toOpenApi(stockSettingsSchema) })
  @ApiOkResponse({ schema: toOpenApi(stockSettingsSchema) })
  updateSettings(
    @FromActor() actor: Actor,
    @Body(new ZodValidationPipe(stockSettingsSchema)) body: StockSettings,
  ) {
    return this.settings.updateStock(actor, body);
  }

  @Post('storage-places')
  @HttpCode(204)
  @StaffOnly({ permission: 'stock.manage' })
  @ApiBody({ schema: toOpenApi(storagePlaceInputSchema) })
  addPlace(
    @FromStaff() staff: CurrentStaff,
    @FromActor() actor: Actor,
    @Body(new ZodValidationPipe(storagePlaceInputSchema)) body: StoragePlaceInput,
  ) {
    return this.stock.savePlace({ ...actor, id: staff.id }, null, body);
  }

  @Put('storage-places/:id')
  @HttpCode(204)
  @StaffOnly({ permission: 'stock.manage' })
  @ApiBody({ schema: toOpenApi(storagePlaceInputSchema) })
  updatePlace(
    @FromStaff() staff: CurrentStaff,
    @FromActor() actor: Actor,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(storagePlaceInputSchema)) body: StoragePlaceInput,
  ) {
    return this.stock.savePlace({ ...actor, id: staff.id }, id, body);
  }

  @Get('materials')
  @ApiOkResponse({ schema: toOpenApi(materialsSchema) })
  listMaterials() {
    return this.materials.list();
  }

  @Post('materials')
  @HttpCode(204)
  @StaffOnly({ permission: 'stock.manage' })
  @ApiBody({ schema: toOpenApi(materialInputSchema) })
  addMaterial(
    @FromStaff() staff: CurrentStaff,
    @FromActor() actor: Actor,
    @Body(new ZodValidationPipe(materialInputSchema)) body: MaterialInput,
  ) {
    return this.materials.create({ ...actor, id: staff.id }, body);
  }

  @Put('materials/:id')
  @HttpCode(204)
  @StaffOnly({ permission: 'stock.manage' })
  @ApiBody({ schema: toOpenApi(updateMaterialSchema) })
  updateMaterial(
    @FromStaff() staff: CurrentStaff,
    @FromActor() actor: Actor,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(updateMaterialSchema)) body: UpdateMaterial,
  ) {
    return this.materials.update({ ...actor, id: staff.id }, id, body);
  }

  @Post('materials/:id/lots')
  @HttpCode(204)
  @StaffOnly({ permission: 'batches.record' })
  @ApiBody({ schema: toOpenApi(receiveMaterialSchema) })
  receive(
    @FromStaff() staff: CurrentStaff,
    @FromActor() actor: Actor,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(receiveMaterialSchema)) body: ReceiveMaterial,
  ) {
    return this.materials.receive({ ...actor, id: staff.id }, id, body);
  }

  @Get('recipes')
  @ApiOkResponse({ schema: toOpenApi(recipesSchema) })
  recipes() {
    return this.materials.recipes();
  }

  @Put('recipes/:productId')
  @HttpCode(204)
  @StaffOnly({ permission: 'stock.manage' })
  @ApiBody({ schema: toOpenApi(recipeInputSchema) })
  setRecipe(
    @FromStaff() staff: CurrentStaff,
    @FromActor() actor: Actor,
    @Param('productId') productId: string,
    @Body(new ZodValidationPipe(recipeInputSchema)) body: RecipeInput,
  ) {
    return this.materials.setRecipe({ ...actor, id: staff.id }, productId, body);
  }
}
