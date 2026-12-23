import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Inject,
  Param,
  Patch,
  Post,
  Put,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBody, ApiConsumes, ApiTags } from '@nestjs/swagger';
import {
  categoryInputSchema,
  createPriceSchema,
  createProductSchema,
  createVariantSchema,
  dailyLimitSchema,
  dateSchema,
  imageAltSchema,
  productInputSchema,
  productStatusInputSchema,
  variantActiveSchema,
  type CategoryInput,
  type CreatePrice,
  type CreateProduct,
  type CreateVariant,
  type DailyLimit,
  type ProductInput,
  type ProductStatus,
  milkFigureSchema,
  type MilkFigure,
} from '@freshfactory/contracts';
import { StaffOnly } from '../auth/access.js';
import { FromActor } from '../auth/actor.js';
import { toOpenApi } from '../common/to-open-api.js';
import { ZodValidationPipe } from '../common/zod-validation.pipe.js';
import { MAX_UPLOAD_BYTES } from '../files/clean-image.js';
import type { Actor } from '../staff/staff.service.js';
import { AdminCatalogueService } from './admin-catalogue.service.js';

/** Changes need the "manage" permission unless a route states otherwise. */
@ApiTags('Catalogue management')
@StaffOnly({ permission: 'catalogue.manage' })
@Controller('admin')
export class AdminCatalogueController {
  constructor(@Inject(AdminCatalogueService) private readonly catalogue: AdminCatalogueService) {}

  @Get('categories')
  @StaffOnly({ permission: 'catalogue.view' })
  listCategories() {
    return this.catalogue.listCategories();
  }

  @Post('categories')
  @ApiBody({ schema: toOpenApi(categoryInputSchema) })
  createCategory(
    @FromActor() actor: Actor,
    @Body(new ZodValidationPipe(categoryInputSchema)) body: CategoryInput,
  ) {
    return this.catalogue.createCategory(actor, body);
  }

  @Patch('categories/:id')
  @ApiBody({ schema: toOpenApi(categoryInputSchema) })
  updateCategory(
    @FromActor() actor: Actor,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(categoryInputSchema)) body: CategoryInput,
  ) {
    return this.catalogue.updateCategory(actor, id, body);
  }

  @Get('products')
  @StaffOnly({ permission: 'catalogue.view' })
  listProducts() {
    return this.catalogue.listProducts();
  }

  @Get('products/:id')
  @StaffOnly({ permission: 'catalogue.view' })
  getProduct(@Param('id') id: string) {
    return this.catalogue.getProduct(id);
  }

  @Post('products')
  @ApiBody({ schema: toOpenApi(createProductSchema) })
  createProduct(
    @FromActor() actor: Actor,
    @Body(new ZodValidationPipe(createProductSchema)) body: CreateProduct,
  ) {
    return this.catalogue.createProduct(actor, body);
  }

  @Patch('products/:id')
  @ApiBody({ schema: toOpenApi(productInputSchema) })
  updateProduct(
    @FromActor() actor: Actor,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(productInputSchema)) body: ProductInput,
  ) {
    return this.catalogue.updateProduct(actor, id, body);
  }

  @Put('products/:id/status')
  @ApiBody({ schema: toOpenApi(productStatusInputSchema) })
  setStatus(
    @FromActor() actor: Actor,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(productStatusInputSchema)) body: { status: ProductStatus },
  ) {
    return this.catalogue.setStatus(actor, id, body.status);
  }

  @Post('products/:id/variants')
  @ApiBody({ schema: toOpenApi(createVariantSchema) })
  addVariant(
    @FromActor() actor: Actor,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(createVariantSchema)) body: CreateVariant,
  ) {
    return this.catalogue.addVariant(actor, id, body);
  }

  @Patch('variants/:id')
  @ApiBody({ schema: toOpenApi(variantActiveSchema) })
  setVariantActive(
    @FromActor() actor: Actor,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(variantActiveSchema)) body: { active: boolean },
  ) {
    return this.catalogue.setVariantActive(actor, id, body.active);
  }

  @Post('variants/:id/prices')
  @ApiBody({ schema: toOpenApi(createPriceSchema) })
  addPrice(
    @FromActor() actor: Actor,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(createPriceSchema)) body: CreatePrice,
  ) {
    return this.catalogue.addPrice(actor, id, body);
  }

  @Delete('prices/:id')
  cancelPrice(@FromActor() actor: Actor, @Param('id') id: string) {
    return this.catalogue.cancelPrice(actor, id);
  }

  @Put('products/:id/daily-limit')
  @StaffOnly({ permission: 'catalogue.limits' })
  @ApiBody({ schema: toOpenApi(dailyLimitSchema) })
  setDailyLimit(
    @FromActor() actor: Actor,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(dailyLimitSchema)) body: DailyLimit,
  ) {
    return this.catalogue.setDailyLimit(actor, id, body.limit);
  }

  @Put('products/:id/milk')
  @StaffOnly({ permission: 'supply.plan' })
  @ApiBody({ schema: toOpenApi(milkFigureSchema) })
  setMilkFigure(
    @FromActor() actor: Actor,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(milkFigureSchema)) body: MilkFigure,
  ) {
    return this.catalogue.setMilkFigure(actor, id, body.milkMlPerMeasure);
  }

  @Put('products/:id/daily-limits/:date')
  @StaffOnly({ permission: 'catalogue.limits' })
  @ApiBody({ schema: toOpenApi(dailyLimitSchema) })
  setDateLimit(
    @FromActor() actor: Actor,
    @Param('id') id: string,
    @Param('date', new ZodValidationPipe(dateSchema)) date: string,
    @Body(new ZodValidationPipe(dailyLimitSchema)) body: DailyLimit,
  ) {
    return this.catalogue.setDateLimit(actor, id, date, body.limit);
  }

  @Post('products/:id/images')
  @HttpCode(201)
  @ApiConsumes('multipart/form-data')
  @UseInterceptors(
    FileInterceptor('file', { limits: { fileSize: MAX_UPLOAD_BYTES, files: 1, fields: 5 } }),
  )
  addImage(
    @FromActor() actor: Actor,
    @Param('id') id: string,
    @UploadedFile() file: Express.Multer.File | undefined,
    @Body(new ZodValidationPipe(imageAltSchema)) body: { alt: string },
  ) {
    if (!file) throw new BadRequestException('Choose a photo.');
    return this.catalogue.addImage(actor, id, file.buffer, body.alt);
  }

  @Delete('images/:id')
  removeImage(@FromActor() actor: Actor, @Param('id') id: string) {
    return this.catalogue.removeImage(actor, id);
  }
}
