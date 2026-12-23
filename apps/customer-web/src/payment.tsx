import {
  formatPaise,
  paymentStartSchema,
  type Customer,
  type PaymentStart,
  type TestPayment,
} from '@freshfactory/contracts';
import { apiSend, Button, Dialog, messageOf, Notice } from '@freshfactory/ui';
import { useMutation } from '@tanstack/react-query';
import type { z } from 'zod';

const SCRIPT = 'https://checkout.razorpay.com/v1/checkout.js';

interface RazorpayResult {
  razorpay_payment_id: string;
  razorpay_signature: string;
}
interface RazorpayWindow {
  open(): void;
}
declare global {
  interface Window {
    Razorpay?: new (options: object) => RazorpayWindow;
  }
}

let loading: Promise<void> | null = null;
/** Loaded only when someone pays, so other pages never contact Razorpay. */
function loadRazorpay(): Promise<void> {
  loading ??= new Promise<void>((resolve, reject) => {
    const script = document.createElement('script');
    script.src = SCRIPT;
    script.onload = () => resolve();
    script.onerror = () => {
      script.remove();
      loading = null; // Lets the next try load it again.
      reject(new Error('The payment window did not load.'));
    };
    document.head.append(script);
  });
  return loading;
}

/** The path is what is being paid for: an order, or money for the balance. */
export const startPayment = async (path: string): Promise<PaymentStart> =>
  paymentStartSchema.parse(await apiSend('POST', `${path}/payment`));

/** Resolves with the result to verify, or null when the customer closed the window. */
export async function openRazorpay(
  start: Extract<PaymentStart, { provider: 'razorpay' }>,
  description: string,
  customer: Customer,
): Promise<{ paymentId: string; signature: string } | null> {
  await loadRazorpay();
  const Razorpay = window.Razorpay;
  if (!Razorpay) throw new Error('The payment window did not load.');
  return new Promise((resolve) => {
    new Razorpay({
      key: start.keyId,
      order_id: start.gatewayOrderId,
      amount: start.amountPaise,
      currency: 'INR',
      name: 'FreshFactory',
      description,
      timeout: start.secondsLeft,
      prefill: { name: customer.name, email: customer.email, contact: customer.phone ?? '' },
      theme: { color: '#17633f' },
      handler: (result: RazorpayResult) =>
        resolve({ paymentId: result.razorpay_payment_id, signature: result.razorpay_signature }),
      modal: { ondismiss: () => resolve(null) },
    }).open();
  });
}

const outcomes: { outcome: TestPayment['outcome']; label: string }[] = [
  { outcome: 'success', label: 'Pay successfully' },
  { outcome: 'failure', label: 'Fail the payment' },
  { outcome: 'delay', label: 'Pay, but confirm 20 seconds later' },
];

export function TestPaymentDialog<T>({
  path,
  amountPaise,
  schema,
  onDone,
  onClose,
}: {
  path: string;
  amountPaise: number;
  /** What the API answers with. */
  schema: z.ZodType<T>;
  onDone: (result: T) => void;
  onClose: () => void;
}) {
  const pay = useMutation({
    mutationFn: async (outcome: TestPayment['outcome']) =>
      schema.parse(await apiSend('POST', `${path}/payment/test`, { outcome })),
    onSuccess: onDone,
  });
  return (
    <Dialog title="Test payment" onClose={onClose}>
      <p className="text-muted-foreground">
        No real money moves. Choose what should happen to this {formatPaise(amountPaise)} payment.
      </p>
      {pay.isError && <Notice kind="error">{messageOf(pay.error)}</Notice>}
      <div className="mt-5 grid gap-3">
        {outcomes.map(({ outcome, label }) => (
          <Button
            key={outcome}
            variant={outcome === 'success' ? 'default' : 'outline'}
            disabled={pay.isPending}
            onClick={() => pay.mutate(outcome)}
          >
            {label}
          </Button>
        ))}
        <Button variant="ghost" onClick={onClose}>
          Close without paying
        </Button>
      </div>
    </Dialog>
  );
}
