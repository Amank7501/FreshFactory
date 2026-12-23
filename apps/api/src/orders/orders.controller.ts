import { Body, Controller, Get, HttpCode, Inject, Param, Post, Query } from '@nestjs/common';
import { ApiBody, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import {
  listOf,
  orderSchema,
  paymentStartSchema,
  placeOrderSchema,
  quoteInputSchema,
  quoteSchema,
  testPaymentSchema,
  verifyPaymentSchema,
  type PlaceOrder,
  type QuoteInput,
  type TestPayment,
  type VerifyPayment,
} from '@freshfactory/contracts';
import { z } from 'zod';
import { CustomerOnly, FromCustomer, Public, type CurrentCustomer } from '../auth/access.js';
import { toOpenApi } from '../common/to-open-api.js';
import { ZodValidationPipe } from '../common/zod-validation.pipe.js';
import { PaymentsService } from '../payments/payments.service.js';
import { OrdersService } from './orders.service.js';

const cursorSchema = z.object({ cursor: z.uuid().optional() });

@ApiTags('Orders')
@CustomerOnly()
@Controller()
export class OrdersController {
  constructor(
    @Inject(OrdersService) private readonly orders: OrdersService,
    @Inject(PaymentsService) private readonly payments: PaymentsService,
  ) {}

  @Post('cart/quote')
  @Public()
  @HttpCode(200)
  @ApiBody({ schema: toOpenApi(quoteInputSchema) })
  @ApiOkResponse({ schema: toOpenApi(quoteSchema) })
  quote(@Body(new ZodValidationPipe(quoteInputSchema)) body: QuoteInput) {
    return this.orders.quote(body);
  }

  @Get('orders')
  @ApiOkResponse({ schema: toOpenApi(listOf(orderSchema)) })
  list(
    @FromCustomer() customer: CurrentCustomer,
    @Query(new ZodValidationPipe(cursorSchema)) query: { cursor?: string },
  ) {
    return this.orders.list(customer.id, query.cursor);
  }

  @Get('orders/:id')
  @ApiOkResponse({ schema: toOpenApi(orderSchema) })
  get(@FromCustomer() customer: CurrentCustomer, @Param('id') id: string) {
    return this.orders.get(customer.id, id);
  }

  @Post('orders')
  @ApiBody({ schema: toOpenApi(placeOrderSchema) })
  place(
    @FromCustomer() customer: CurrentCustomer,
    @Body(new ZodValidationPipe(placeOrderSchema)) body: PlaceOrder,
  ) {
    return this.orders.place(customer.id, body);
  }

  @Post('orders/:id/cancel')
  @HttpCode(200)
  cancel(@FromCustomer() customer: CurrentCustomer, @Param('id') id: string) {
    return this.orders.cancel(customer.id, id);
  }

  @Post('orders/:id/payment')
  @HttpCode(200)
  @ApiOkResponse({ schema: toOpenApi(paymentStartSchema) })
  startPayment(@FromCustomer() customer: CurrentCustomer, @Param('id') id: string) {
    return this.payments.start(customer.id, { orderId: id });
  }

  @Post('orders/:id/payment/verify')
  @HttpCode(200)
  @ApiBody({ schema: toOpenApi(verifyPaymentSchema) })
  async verifyPayment(
    @FromCustomer() customer: CurrentCustomer,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(verifyPaymentSchema)) body: VerifyPayment,
  ) {
    await this.payments.verify(customer.id, { orderId: id }, body);
    return this.orders.get(customer.id, id);
  }

  /** Works only with the test provider, which production refuses. */
  @Post('orders/:id/payment/test')
  @HttpCode(200)
  @ApiBody({ schema: toOpenApi(testPaymentSchema) })
  async payInTestMode(
    @FromCustomer() customer: CurrentCustomer,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(testPaymentSchema)) body: TestPayment,
  ) {
    await this.payments.payInTestMode(customer.id, { orderId: id }, body.outcome);
    return this.orders.get(customer.id, id);
  }
}
