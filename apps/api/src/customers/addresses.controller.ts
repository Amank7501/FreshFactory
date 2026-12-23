import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Inject,
  Param,
  Patch,
  Post,
} from '@nestjs/common';
import { ApiBody, ApiCreatedResponse, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import {
  addressInputSchema,
  addressSchema,
  listOf,
  type AddressInput,
} from '@freshfactory/contracts';
import { CustomerOnly, FromCustomer, type CurrentCustomer } from '../auth/access.js';
import { toOpenApi } from '../common/to-open-api.js';
import { ZodValidationPipe } from '../common/zod-validation.pipe.js';
import { AddressesService } from './addresses.service.js';

@ApiTags('Customer addresses')
@CustomerOnly()
@Controller('me/addresses')
export class AddressesController {
  constructor(@Inject(AddressesService) private readonly addresses: AddressesService) {}

  @Get()
  @ApiOkResponse({ schema: toOpenApi(listOf(addressSchema)) })
  list(@FromCustomer() customer: CurrentCustomer) {
    return this.addresses.list(customer.id);
  }

  @Post()
  @ApiBody({ schema: toOpenApi(addressInputSchema) })
  @ApiCreatedResponse({ schema: toOpenApi(addressSchema) })
  create(
    @FromCustomer() customer: CurrentCustomer,
    @Body(new ZodValidationPipe(addressInputSchema)) body: AddressInput,
  ) {
    return this.addresses.create(customer.id, body);
  }

  /** Replaces every field of the address. */
  @Patch(':id')
  @ApiBody({ schema: toOpenApi(addressInputSchema) })
  @ApiOkResponse({ schema: toOpenApi(addressSchema) })
  update(
    @FromCustomer() customer: CurrentCustomer,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(addressInputSchema)) body: AddressInput,
  ) {
    return this.addresses.update(customer.id, id, body);
  }

  @Delete(':id')
  @HttpCode(204)
  remove(@FromCustomer() customer: CurrentCustomer, @Param('id') id: string) {
    return this.addresses.remove(customer.id, id);
  }
}
