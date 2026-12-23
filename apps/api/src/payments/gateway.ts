export interface GatewayPayment {
  id: string;
  /** Only "captured" means the money is ours. */
  status: 'created' | 'authorized' | 'captured' | 'failed' | 'refunded';
  amountPaise: number;
  currency: string;
}

export interface GatewayRefund {
  id: string;
  status: 'pending' | 'processed' | 'failed';
}

/** What the app needs from a payment provider. */
export interface PaymentGateway {
  readonly provider: 'razorpay' | 'test';
  /** Sent to the browser. It is public, unlike the secret. */
  readonly publicKey: string;
  createOrder(input: { amountPaise: number; receipt: string }): Promise<string>;
  /** The provider's own record of every attempt to pay. This is the only proof of payment. */
  listPayments(gatewayOrderId: string): Promise<GatewayPayment[]>;
  /** Repeating a request with the same key never returns the money twice. */
  refund(input: { paymentId: string; amountPaise: number; key: string }): Promise<GatewayRefund>;
  getRefund(refundId: string): Promise<GatewayRefund>;
  /** Checks that a result shown by the browser really came from the provider. */
  isGenuineResult(gatewayOrderId: string, paymentId: string, signature: string): boolean;
}

export const PAYMENT_GATEWAY = Symbol('PAYMENT_GATEWAY');

/** The provider clearly refused a request, so nothing happened there. Other errors are uncertain. */
export class GatewayRefusal extends Error {}
