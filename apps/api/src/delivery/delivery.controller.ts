import { Controller, Get, Inject, Query } from '@nestjs/common';
import { ApiOkResponse, ApiQuery, ApiTags } from '@nestjs/swagger';
import {
  deliveryOptionsSchema,
  pincodeSchema,
  serviceabilitySchema,
} from '@freshfactory/contracts';
import { z } from 'zod';
import { Public } from '../auth/access.js';
import { toOpenApi } from '../common/to-open-api.js';
import { ZodValidationPipe } from '../common/zod-validation.pipe.js';
import { DeliveryService } from './delivery.service.js';

const querySchema = z.object({ pincode: pincodeSchema });

@ApiTags('Delivery')
@Public()
@Controller()
export class DeliveryController {
  constructor(@Inject(DeliveryService) private readonly delivery: DeliveryService) {}

  @Get('serviceability')
  @ApiQuery({ name: 'pincode' })
  @ApiOkResponse({ schema: toOpenApi(serviceabilitySchema) })
  serviceability(@Query(new ZodValidationPipe(querySchema)) query: { pincode: string }) {
    return this.delivery.isServed(query.pincode);
  }

  @Get('delivery-options')
  @ApiQuery({ name: 'pincode' })
  @ApiOkResponse({ schema: toOpenApi(deliveryOptionsSchema) })
  options(@Query(new ZodValidationPipe(querySchema)) query: { pincode: string }) {
    return this.delivery.options(query.pincode);
  }
}
