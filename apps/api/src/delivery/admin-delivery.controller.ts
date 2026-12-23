import { Body, Controller, Delete, Get, Inject, Param, Patch, Post, Put } from '@nestjs/common';
import { ApiBody, ApiTags } from '@nestjs/swagger';
import {
  dateSchema,
  deliverySettingsSchema,
  slotExceptionInputSchema,
  slotInputSchema,
  zoneInputSchema,
  type DeliverySettings,
  type SlotExceptionInput,
  type SlotInput,
  type ZoneInput,
} from '@freshfactory/contracts';
import { StaffOnly } from '../auth/access.js';
import { FromActor } from '../auth/actor.js';
import { toOpenApi } from '../common/to-open-api.js';
import { ZodValidationPipe } from '../common/zod-validation.pipe.js';
import { SettingsService } from '../settings/settings.service.js';
import type { Actor } from '../staff/staff.service.js';
import { AdminDeliveryService } from './admin-delivery.service.js';

/** Changes need the "manage" permission unless a route states otherwise. */
@ApiTags('Delivery management')
@StaffOnly({ permission: 'delivery.manage' })
@Controller('admin')
export class AdminDeliveryController {
  constructor(
    @Inject(AdminDeliveryService) private readonly delivery: AdminDeliveryService,
    @Inject(SettingsService) private readonly settings: SettingsService,
  ) {}

  @Get('zones')
  @StaffOnly({ permission: 'delivery.view' })
  listZones() {
    return this.delivery.listZones();
  }

  @Get('zones/:id')
  @StaffOnly({ permission: 'delivery.view' })
  getZone(@Param('id') id: string) {
    return this.delivery.getZone(id);
  }

  @Post('zones')
  @ApiBody({ schema: toOpenApi(zoneInputSchema) })
  createZone(
    @FromActor() actor: Actor,
    @Body(new ZodValidationPipe(zoneInputSchema)) body: ZoneInput,
  ) {
    return this.delivery.createZone(actor, body);
  }

  @Patch('zones/:id')
  @ApiBody({ schema: toOpenApi(zoneInputSchema) })
  updateZone(
    @FromActor() actor: Actor,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(zoneInputSchema)) body: ZoneInput,
  ) {
    return this.delivery.updateZone(actor, id, body);
  }

  @Post('zones/:id/slots')
  @ApiBody({ schema: toOpenApi(slotInputSchema) })
  addSlot(
    @FromActor() actor: Actor,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(slotInputSchema)) body: SlotInput,
  ) {
    return this.delivery.addSlot(actor, id, body);
  }

  @Patch('slots/:id')
  @ApiBody({ schema: toOpenApi(slotInputSchema) })
  updateSlot(
    @FromActor() actor: Actor,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(slotInputSchema)) body: SlotInput,
  ) {
    return this.delivery.updateSlot(actor, id, body);
  }

  @Put('slots/:id/exceptions/:date')
  @StaffOnly({ permission: 'delivery.exceptions' })
  @ApiBody({ schema: toOpenApi(slotExceptionInputSchema) })
  setException(
    @FromActor() actor: Actor,
    @Param('id') id: string,
    @Param('date', new ZodValidationPipe(dateSchema)) date: string,
    @Body(new ZodValidationPipe(slotExceptionInputSchema)) body: SlotExceptionInput,
  ) {
    return this.delivery.setException(actor, id, date, body);
  }

  @Delete('slots/:id/exceptions/:date')
  @StaffOnly({ permission: 'delivery.exceptions' })
  removeException(
    @FromActor() actor: Actor,
    @Param('id') id: string,
    @Param('date', new ZodValidationPipe(dateSchema)) date: string,
  ) {
    return this.delivery.setException(actor, id, date, null);
  }

  @Get('delivery-settings')
  @StaffOnly({ permission: 'delivery.view' })
  getSettings() {
    return this.settings.getDelivery();
  }

  @Put('delivery-settings')
  @ApiBody({ schema: toOpenApi(deliverySettingsSchema) })
  updateSettings(
    @FromActor() actor: Actor,
    @Body(new ZodValidationPipe(deliverySettingsSchema)) body: DeliverySettings,
  ) {
    return this.settings.updateDelivery(actor, body);
  }
}
