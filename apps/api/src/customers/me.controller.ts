import { Body, Controller, Get, HttpCode, Inject, Patch, Post } from '@nestjs/common';
import { ApiBody, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import {
  acceptTermsSchema,
  customerSchema,
  updateCustomerSchema,
  type UpdateCustomer,
} from '@freshfactory/contracts';
import { CustomerOnly, FromCustomer, type CurrentCustomer } from '../auth/access.js';
import { toOpenApi } from '../common/to-open-api.js';
import { ZodValidationPipe } from '../common/zod-validation.pipe.js';
import { CustomersService } from './customers.service.js';

@ApiTags('Customer account')
@CustomerOnly()
@Controller('me')
export class MeController {
  constructor(@Inject(CustomersService) private readonly customers: CustomersService) {}

  @Get()
  @ApiOkResponse({ schema: toOpenApi(customerSchema) })
  get(@FromCustomer() customer: CurrentCustomer) {
    return this.customers.get(customer.id);
  }

  @Patch()
  @ApiBody({ schema: toOpenApi(updateCustomerSchema) })
  @ApiOkResponse({ schema: toOpenApi(customerSchema) })
  update(
    @FromCustomer() customer: CurrentCustomer,
    @Body(new ZodValidationPipe(updateCustomerSchema)) body: UpdateCustomer,
  ) {
    return this.customers.update(customer.id, body);
  }

  @Post('consents')
  @HttpCode(200)
  @ApiBody({ schema: toOpenApi(acceptTermsSchema) })
  @ApiOkResponse({ schema: toOpenApi(customerSchema) })
  acceptTerms(
    @FromCustomer() customer: CurrentCustomer,
    @Body(new ZodValidationPipe(acceptTermsSchema)) body: { termsVersion: string },
  ) {
    return this.customers.acceptTerms(customer.id, body.termsVersion);
  }
}
