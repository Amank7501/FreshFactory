import { Body, Controller, Get, HttpCode, Inject, Param, Post } from '@nestjs/common';
import { ApiBody, ApiCreatedResponse, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import {
  balanceSchema,
  createTopUpSchema,
  paymentStartSchema,
  requestReturnSchema,
  testPaymentSchema,
  topUpSchema,
  verifyPaymentSchema,
  type CreateTopUp,
  type RequestReturn,
  type TestPayment,
  type VerifyPayment,
} from '@freshfactory/contracts';
import { CustomerOnly, FromCustomer, type CurrentCustomer } from '../auth/access.js';
import { toOpenApi } from '../common/to-open-api.js';
import { ZodValidationPipe } from '../common/zod-validation.pipe.js';
import { PaymentsService } from '../payments/payments.service.js';
import { BalanceService } from './balance.service.js';

@ApiTags('Balance')
@CustomerOnly()
@Controller('balance')
export class BalanceController {
  constructor(
    @Inject(BalanceService) private readonly balance: BalanceService,
    @Inject(PaymentsService) private readonly payments: PaymentsService,
  ) {}

  @Get()
  @ApiOkResponse({ schema: toOpenApi(balanceSchema) })
  get(@FromCustomer() customer: CurrentCustomer) {
    return this.balance.get(customer.id);
  }

  @Post('returns')
  @ApiBody({ schema: toOpenApi(requestReturnSchema) })
  async requestReturn(
    @FromCustomer() customer: CurrentCustomer,
    @Body(new ZodValidationPipe(requestReturnSchema)) body: RequestReturn,
  ) {
    await this.balance.requestReturn(customer.id, body.amountPaise);
    return this.balance.get(customer.id);
  }

  @Post('top-ups')
  @ApiBody({ schema: toOpenApi(createTopUpSchema) })
  @ApiCreatedResponse({ schema: toOpenApi(topUpSchema) })
  createTopUp(
    @FromCustomer() customer: CurrentCustomer,
    @Body(new ZodValidationPipe(createTopUpSchema)) body: CreateTopUp,
  ) {
    return this.balance.createTopUp(customer.id, body);
  }

  @Post('top-ups/:id/payment')
  @HttpCode(200)
  @ApiOkResponse({ schema: toOpenApi(paymentStartSchema) })
  startPayment(@FromCustomer() customer: CurrentCustomer, @Param('id') topUpId: string) {
    return this.payments.start(customer.id, { topUpId });
  }

  @Post('top-ups/:id/payment/verify')
  @HttpCode(200)
  @ApiBody({ schema: toOpenApi(verifyPaymentSchema) })
  async verifyPayment(
    @FromCustomer() customer: CurrentCustomer,
    @Param('id') topUpId: string,
    @Body(new ZodValidationPipe(verifyPaymentSchema)) body: VerifyPayment,
  ) {
    await this.payments.verify(customer.id, { topUpId }, body);
    return this.balance.getTopUp(customer.id, topUpId);
  }

  /** Works only with the test provider, which production refuses. */
  @Post('top-ups/:id/payment/test')
  @HttpCode(200)
  @ApiBody({ schema: toOpenApi(testPaymentSchema) })
  async payInTestMode(
    @FromCustomer() customer: CurrentCustomer,
    @Param('id') topUpId: string,
    @Body(new ZodValidationPipe(testPaymentSchema)) body: TestPayment,
  ) {
    await this.payments.payInTestMode(customer.id, { topUpId }, body.outcome);
    return this.balance.getTopUp(customer.id, topUpId);
  }
}
