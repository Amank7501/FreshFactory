import {
  BadRequestException,
  Body,
  Controller,
  Delete,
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
import { ApiBody, ApiConsumes, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import {
  dateSchema,
  documentCheckSchema,
  documentInputSchema,
  farmerAccountSchema,
  farmerFilterSchema,
  farmerInputSchema,
  farmerRateSchema,
  farmerSchema,
  farmerSummarySchema,
  listOf,
  paymentDetailsSchema,
  type DocumentInput,
  type FarmerFilter,
  type FarmerInput,
  type FarmerRate,
  type PaymentDetails,
} from '@freshfactory/contracts';
import { z } from 'zod';
import { FromStaff, StaffOnly, type CurrentStaff } from '../auth/access.js';
import { FromActor } from '../auth/actor.js';
import { toOpenApi } from '../common/to-open-api.js';
import { ZodValidationPipe } from '../common/zod-validation.pipe.js';
import { MAX_UPLOAD_BYTES } from '../files/clean-image.js';
import type { Actor } from '../staff/staff.service.js';
import { FarmerDocumentsService } from './farmer-documents.service.js';
import { FarmersService } from './farmers.service.js';

@ApiTags('Farmers')
@StaffOnly({ permission: 'farmers.view' })
@Controller('admin/farmers')
export class FarmersController {
  constructor(
    @Inject(FarmersService) private readonly farmers: FarmersService,
    @Inject(FarmerDocumentsService) private readonly documents: FarmerDocumentsService,
  ) {}

  @Get()
  @ApiOkResponse({ schema: toOpenApi(listOf(farmerSummarySchema)) })
  list(@Query(new ZodValidationPipe(farmerFilterSchema)) filter: FarmerFilter) {
    return this.farmers.list(filter);
  }

  @Get(':id')
  @ApiOkResponse({ schema: toOpenApi(farmerSchema) })
  get(@FromStaff() staff: CurrentStaff, @Param('id') id: string) {
    return this.farmers.get(id, staff.role);
  }

  @Post()
  @StaffOnly({ permission: 'farmers.manage' })
  @ApiBody({ schema: toOpenApi(farmerInputSchema) })
  create(
    @FromActor() actor: Actor,
    @Body(new ZodValidationPipe(farmerInputSchema)) body: FarmerInput,
  ) {
    return this.farmers.create(actor, body);
  }

  @Put(':id')
  @HttpCode(204)
  @StaffOnly({ permission: 'farmers.manage' })
  @ApiBody({ schema: toOpenApi(farmerInputSchema) })
  update(
    @FromActor() actor: Actor,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(farmerInputSchema)) body: FarmerInput,
  ) {
    return this.farmers.update(actor, id, body);
  }

  // ---- Documents ----

  @Post(':id/documents')
  @HttpCode(204)
  @StaffOnly({ permission: 'farmers.manage' })
  @ApiConsumes('multipart/form-data')
  @UseInterceptors(
    FileInterceptor('file', { limits: { fileSize: MAX_UPLOAD_BYTES, files: 1, fields: 5 } }),
  )
  addDocument(
    @FromStaff() staff: CurrentStaff,
    @FromActor() actor: Actor,
    @Param('id') id: string,
    @UploadedFile() file: Express.Multer.File | undefined,
    @Body(new ZodValidationPipe(documentInputSchema)) body: DocumentInput,
  ) {
    if (!file) throw new BadRequestException('Choose a file.');
    return this.documents.add({ ...actor, id: staff.id }, id, file.buffer, body);
  }

  @Get(':id/documents/:documentId')
  @StaffOnly({ permission: 'farmers.manage' })
  @Header('cache-control', 'private, no-store')
  @Header('x-content-type-options', 'nosniff')
  @ApiOkResponse({ content: { 'image/webp': {}, 'application/pdf': {} } })
  readDocument(@Param('id') id: string, @Param('documentId') documentId: string) {
    return this.documents.read(id, documentId);
  }

  @Put(':id/documents/:documentId/check')
  @HttpCode(204)
  @StaffOnly({ permission: 'farmers.manage' })
  @ApiBody({ schema: toOpenApi(documentCheckSchema) })
  checkDocument(
    @FromStaff() staff: CurrentStaff,
    @FromActor() actor: Actor,
    @Param('id') id: string,
    @Param('documentId') documentId: string,
    @Body(new ZodValidationPipe(documentCheckSchema)) body: { checked: boolean },
  ) {
    return this.documents.setChecked({ ...actor, id: staff.id }, id, documentId, body.checked);
  }

  @Delete(':id/documents/:documentId')
  @HttpCode(204)
  @StaffOnly({ permission: 'farmers.manage' })
  removeDocument(
    @FromActor() actor: Actor,
    @Param('id') id: string,
    @Param('documentId') documentId: string,
  ) {
    return this.documents.remove(actor, id, documentId);
  }

  // ---- Payment details ----

  @Get(':id/payment-details')
  @StaffOnly({ permission: 'farmers.payment' })
  @Header('cache-control', 'private, no-store')
  @ApiOkResponse({ schema: toOpenApi(z.object({ details: paymentDetailsSchema.nullable() })) })
  readPaymentDetails(@FromActor() actor: Actor, @Param('id') id: string) {
    return this.farmers.readPaymentDetails(actor, id);
  }

  @Put(':id/payment-details')
  @HttpCode(204)
  @StaffOnly({ permission: 'farmers.payment' })
  @ApiBody({ schema: toOpenApi(paymentDetailsSchema) })
  savePaymentDetails(
    @FromActor() actor: Actor,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(paymentDetailsSchema)) body: PaymentDetails,
  ) {
    return this.farmers.savePaymentDetails(actor, id, body);
  }

  // ---- Rates and money ----

  @Get(':id/account')
  @StaffOnly({ permission: 'settlements.prepare' })
  @ApiOkResponse({ schema: toOpenApi(farmerAccountSchema) })
  account(@Param('id') id: string) {
    return this.farmers.account(id);
  }

  @Put(':id/rates')
  @StaffOnly({ permission: 'settlements.approve' })
  @ApiBody({ schema: toOpenApi(farmerRateSchema) })
  @ApiOkResponse({ schema: toOpenApi(farmerAccountSchema) })
  saveRate(
    @FromActor() actor: Actor,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(farmerRateSchema)) body: FarmerRate,
  ) {
    return this.farmers.saveRate(actor, id, body);
  }

  @Delete(':id/rates/:startsOn')
  @StaffOnly({ permission: 'settlements.approve' })
  @ApiOkResponse({ schema: toOpenApi(farmerAccountSchema) })
  removeRate(
    @FromActor() actor: Actor,
    @Param('id') id: string,
    @Param('startsOn', new ZodValidationPipe(dateSchema)) startsOn: string,
  ) {
    return this.farmers.removeRate(actor, id, startsOn);
  }
}
