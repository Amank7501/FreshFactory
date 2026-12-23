import { createHash } from 'node:crypto';
import {
  Controller,
  Headers,
  HttpCode,
  Inject,
  NotFoundException,
  Post,
  Req,
  UnauthorizedException,
  type RawBodyRequest,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { z } from 'zod';
import { Public } from '../auth/access.js';
import { ENV, type Env } from '../config/env.js';
import { PaymentsService } from './payments.service.js';
import { isGenuineSignature } from './razorpay.js';

const entity = <T extends z.ZodRawShape>(shape: T) =>
  z.object({ entity: z.object(shape) }).optional();
const eventSchema = z.object({
  event: z.string().max(100),
  payload: z.object({
    payment: entity({ id: z.string(), order_id: z.string().nullish() }),
    order: entity({ id: z.string() }),
    refund: entity({ payment_id: z.string() }),
  }),
});

@ApiTags('Payment messages')
@Public()
@Controller('webhooks/razorpay')
export class WebhookController {
  constructor(
    @Inject(PaymentsService) private readonly payments: PaymentsService,
    @Inject(ENV) private readonly env: Env,
  ) {}

  /** Only Razorpay knows the secret, so a valid signature proves who sent the message. */
  @Post()
  @HttpCode(200)
  async receive(
    @Req() request: RawBodyRequest<Request>,
    @Headers('x-razorpay-signature') signature: string | undefined,
    @Headers('x-razorpay-event-id') eventId: string | undefined,
  ) {
    const secret = this.env.RAZORPAY_WEBHOOK_SECRET;
    if (this.env.PAYMENT_PROVIDER !== 'razorpay' || !secret) {
      throw new NotFoundException('Not found.');
    }
    if (!request.rawBody || !signature || !isGenuineSignature(request.rawBody, secret, signature)) {
      throw new UnauthorizedException('Invalid signature.');
    }
    // Kinds of message we do not use are accepted, or Razorpay would keep sending them.
    const event = eventSchema.safeParse(request.body).data;
    if (event) {
      const { payment, order, refund } = event.payload;
      await this.payments.handleEvent({
        id: eventId?.slice(0, 200) ?? createHash('sha256').update(request.rawBody).digest('hex'),
        type: event.event,
        gatewayOrderId: order?.entity.id ?? payment?.entity.order_id ?? undefined,
        gatewayPaymentId: refund?.entity.payment_id ?? payment?.entity.id,
      });
    }
    return { received: true };
  }
}
