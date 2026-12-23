import { randomUUID } from 'node:crypto';
import type { TestPayment } from '@freshfactory/contracts';
import type { GatewayPayment, PaymentGateway } from './gateway.js';

const DELAY_MS = 20_000;

export interface TestGateway extends PaymentGateway {
  pay(gatewayOrderId: string, outcome: TestPayment['outcome']): void;
}

/**
 * Pretends to be a payment provider for local use and tests. No money moves.
 * It keeps payments in memory, so they are forgotten when the API restarts.
 */
export function createTestGateway(): TestGateway {
  const orders = new Map<string, { amountPaise: number; payments: GatewayPayment[] }>();
  const find = (id: string) => orders.get(id) ?? { amountPaise: 0, payments: [] };
  return {
    provider: 'test',
    publicKey: 'test',
    async createOrder({ amountPaise }) {
      const id = `test_order_${randomUUID()}`;
      orders.set(id, { amountPaise, payments: [] });
      return id;
    },
    async listPayments(id) {
      return find(id).payments.map((payment) => ({ ...payment }));
    },
    async refund({ key }) {
      return { id: `test_refund_${key}`, status: 'processed' };
    },
    async getRefund(id) {
      return { id, status: 'processed' };
    },
    isGenuineResult: () => false,
    pay(id, outcome) {
      const { amountPaise, payments } = find(id);
      const payment: GatewayPayment = {
        id: `test_payment_${randomUUID()}`,
        status:
          outcome === 'success' ? 'captured' : outcome === 'failure' ? 'failed' : 'authorized',
        amountPaise,
        currency: 'INR',
      };
      payments.push(payment);
      if (outcome === 'delay') {
        setTimeout(() => {
          payment.status = 'captured';
        }, DELAY_MS).unref();
      }
    },
  };
}
