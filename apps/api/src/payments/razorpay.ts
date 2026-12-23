import { createHmac, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import { GatewayRefusal, type PaymentGateway } from './gateway.js';

const API = 'https://api.razorpay.com/v1';
const TIMEOUT_MS = 15_000;

const orderSchema = z.object({ id: z.string() });
const paymentsSchema = z.object({
  items: z.array(
    z.object({
      id: z.string(),
      status: z.enum(['created', 'authorized', 'captured', 'failed', 'refunded']),
      amount: z.number(),
      currency: z.string(),
    }),
  ),
});
const refundSchema = z.object({
  id: z.string(),
  status: z.enum(['pending', 'processed', 'failed']),
});
const errorSchema = z.object({ error: z.object({ description: z.string() }) });

export function isGenuineSignature(content: string | Buffer, secret: string, signature: string) {
  const expected = createHmac('sha256', secret).update(content).digest();
  const received = Buffer.from(signature, 'hex');
  return received.length === expected.length && timingSafeEqual(received, expected);
}

export function createRazorpayGateway(keyId: string, keySecret: string): PaymentGateway {
  const authorization = `Basic ${Buffer.from(`${keyId}:${keySecret}`).toString('base64')}`;

  async function call<T extends z.ZodType>(
    schema: T,
    path: string,
    body?: object,
    headers: Record<string, string> = {},
  ): Promise<z.infer<T>> {
    const response = await fetch(`${API}${path}`, {
      method: body ? 'POST' : 'GET',
      headers: { authorization, 'content-type': 'application/json', ...headers },
      body: body && JSON.stringify(body),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    const result: unknown = await response.json().catch(() => undefined);
    if (response.ok) return schema.parse(result);
    const reason = errorSchema.safeParse(result).data?.error.description ?? 'No reason given';
    const message = `Razorpay answered ${response.status}: ${reason}`;
    // 409 means an identical request is still running, so its result is not known yet.
    const isDefinite = response.status >= 400 && response.status < 500;
    if (isDefinite && ![401, 408, 409, 429].includes(response.status)) {
      throw new GatewayRefusal(message);
    }
    throw new Error(message);
  }
  const part = encodeURIComponent;

  return {
    provider: 'razorpay',
    publicKey: keyId,
    async createOrder({ amountPaise, receipt }) {
      const order = await call(orderSchema, '/orders', {
        amount: amountPaise,
        currency: 'INR',
        receipt,
        // Takes the money as soon as the bank approves, whatever the account's own setting is.
        payment: {
          capture: 'automatic',
          capture_options: {
            automatic_expiry_period: 12,
            manual_expiry_period: 7200,
            refund_speed: 'normal',
          },
        },
      });
      return order.id;
    },
    async listPayments(gatewayOrderId) {
      const { items } = await call(paymentsSchema, `/orders/${part(gatewayOrderId)}/payments`);
      return items.map(({ id, status, amount, currency }) => ({
        id,
        status,
        amountPaise: amount,
        currency,
      }));
    },
    refund({ paymentId, amountPaise, key }) {
      return call(
        refundSchema,
        `/payments/${part(paymentId)}/refund`,
        { amount: amountPaise },
        { 'x-refund-idempotency': key },
      );
    },
    getRefund: (refundId) => call(refundSchema, `/refunds/${part(refundId)}`),
    isGenuineResult: (gatewayOrderId, paymentId, signature) =>
      isGenuineSignature(`${gatewayOrderId}|${paymentId}`, keySecret, signature),
  };
}
