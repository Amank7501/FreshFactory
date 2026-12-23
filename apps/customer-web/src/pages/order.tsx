import {
  formatDate,
  formatInstant,
  formatMinutes,
  formatPaise,
  formatQuantity,
  orderEventLabels,
  orderSchema,
  orderStatusLabels,
  type Order,
} from '@freshfactory/contracts';
import {
  ApiError,
  apiGet,
  apiSend,
  Button,
  Dialog,
  LoadError,
  Loading,
  messageOf,
  Notice,
} from '@freshfactory/ui';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router';
import { addToCart, clearCart } from '../cart.js';
import { openRazorpay, startPayment, TestPaymentDialog } from '../payment.js';
import { useCustomer } from '../session.js';
import { Totals } from '../totals.js';
import { NotFoundPage } from './not-found.js';

const CHECK_EVERY_MS = 4000;
const REFRESH_EVERY_MS = 15_000;
/** Orders whose payment window has opened by itself, so it does not open again. */
const opened = new Set<string>();

export function OrderPage() {
  const { id = '' } = useParams();
  const path = `/orders/${encodeURIComponent(id)}`;
  // True after the customer paid but before the provider confirmed it.
  const [isChecking, setIsChecking] = useState(false);
  const query = useQuery({
    queryKey: ['orders', id],
    queryFn: async ({ signal }) =>
      isChecking
        ? orderSchema.parse(await apiSend('POST', `${path}/payment/verify`))
        : apiGet(path, orderSchema, signal),
    refetchInterval: ({ state }) => {
      const order = state.data;
      if (order?.status === 'AWAITING_PAYMENT')
        return isChecking ? CHECK_EVERY_MS : REFRESH_EVERY_MS;
      return order?.refund && order.refund.status !== 'COMPLETED' ? REFRESH_EVERY_MS : false;
    },
  });
  if (query.isPending) return <Loading />;
  if (query.isError && !query.data) {
    if (query.error instanceof ApiError && query.error.status === 404) return <NotFoundPage />;
    return <LoadError error={query.error} onRetry={() => void query.refetch()} />;
  }
  return <OrderDetail order={query.data} isChecking={isChecking} onChecking={setIsChecking} />;
}

function OrderDetail({
  order,
  isChecking,
  onChecking,
}: {
  order: Order;
  isChecking: boolean;
  onChecking: (isChecking: boolean) => void;
}) {
  const customer = useCustomer();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const location = useLocation();
  const [isTestOpen, setIsTestOpen] = useState(false);
  const [isCancelling, setIsCancelling] = useState(false);

  const show = (next: Order) => {
    queryClient.setQueryData(['orders', order.id], next);
    void queryClient.invalidateQueries({ queryKey: ['orders'], exact: true });
    void queryClient.invalidateQueries({ queryKey: ['notifications'] });
  };
  const pay = useMutation({
    mutationFn: async () => {
      const start = await startPayment(order.id);
      if (start.provider === 'test') {
        setIsTestOpen(true);
        return;
      }
      const result = await openRazorpay(start, order, customer);
      if (result) onChecking(true);
      // Asked even when the window was closed, because some payments finish in another app.
      show(
        orderSchema.parse(
          await apiSend('POST', `/orders/${order.id}/payment/verify`, result ? { result } : {}),
        ),
      );
    },
  });

  const justPlaced = (location.state as { justPlaced?: boolean } | null)?.justPlaced === true;
  const { mutate: openPayment } = pay;
  const { id, canPay } = order;
  useEffect(() => {
    if (!justPlaced || opened.has(id)) return;
    opened.add(id);
    // Emptied here and not at checkout, which would treat an empty cart as nothing to buy.
    clearCart();
    if (canPay) openPayment();
    // Forgets that the order is new, so a reload does not open the payment window again.
    void navigate('.', { replace: true, state: null });
  }, [justPlaced, id, canPay, openPayment, navigate]);

  const isWaiting = isChecking && order.status === 'AWAITING_PAYMENT';
  return (
    <>
      <Link to="/orders" className="text-sm font-semibold text-primary underline">
        All orders
      </Link>
      <h1 className="mt-3 text-2xl font-bold">Order {order.number}</h1>
      <div className="mt-4 space-y-4">
        <StatusNotice order={order} isWaiting={isWaiting} />
        {pay.isError && (
          <Notice kind="error">
            {pay.error instanceof ApiError
              ? messageOf(pay.error)
              : 'The payment window did not open. Check your internet and try again.'}
          </Notice>
        )}
        {order.canPay && !isWaiting && (
          <Button className="w-full" disabled={pay.isPending} onClick={() => pay.mutate()}>
            {order.paymentStatus === 'FAILED' ? 'Try again: pay' : 'Pay'}{' '}
            {formatPaise(order.totalPaise)}
          </Button>
        )}
      </div>

      <section className="mt-8" aria-labelledby="delivery-heading">
        <h2 id="delivery-heading" className="font-semibold">
          Delivery
        </h2>
        <p>
          {formatDate(order.date)}, {formatMinutes(order.startMinute)} to{' '}
          {formatMinutes(order.endMinute)}
        </p>
        <p className="text-muted-foreground">
          {order.address.recipientName}, {order.address.line1}, {order.address.city}{' '}
          {order.address.pincode}
        </p>
      </section>
      <section className="mt-8" aria-labelledby="items-heading">
        <h2 id="items-heading" className="font-semibold">
          Items
        </h2>
        <ul className="my-2 space-y-1">
          {order.items.map((item) => (
            <li key={item.packId} className="flex justify-between gap-4">
              <span>
                {item.quantity} x {item.name}, {formatQuantity(item.size, item.unit)}
              </span>
              <span>{formatPaise(item.pricePaise * item.quantity)}</span>
            </li>
          ))}
        </ul>
        <Totals {...order} />
      </section>
      <section className="mt-8" aria-labelledby="history-heading">
        <h2 id="history-heading" className="font-semibold">
          History
        </h2>
        <ol className="mt-2 space-y-1">
          {order.events.map(({ type, at }) => (
            <li key={`${type}${at}`} className="flex flex-wrap justify-between gap-x-4">
              <span>{orderEventLabels[type]}</span>
              <span className="text-muted-foreground">{formatInstant(at)}</span>
            </li>
          ))}
        </ol>
      </section>
      <div className="mt-8 flex flex-wrap gap-3">
        <Button
          variant="outline"
          onClick={() => {
            addToCart(order.items.map(({ packId, quantity }) => ({ packId, quantity })));
            void navigate('/cart');
          }}
        >
          Order again
        </Button>
        {order.canCancel && (
          <Button
            variant="ghost"
            className="text-destructive"
            onClick={() => setIsCancelling(true)}
          >
            Cancel order
          </Button>
        )}
      </div>
      {isTestOpen && (
        <TestPaymentDialog
          order={order}
          onClose={() => setIsTestOpen(false)}
          onDone={(next) => {
            setIsTestOpen(false);
            onChecking(next.status === 'AWAITING_PAYMENT' && next.paymentStatus === 'PENDING');
            show(next);
          }}
        />
      )}
      {isCancelling && (
        <CancelDialog order={order} onDone={show} onClose={() => setIsCancelling(false)} />
      )}
    </>
  );
}

function StatusNotice({ order, isWaiting }: { order: Order; isWaiting: boolean }) {
  const { status, paymentStatus, refund } = order;
  const refundText = refund
    ? refund.status === 'COMPLETED'
      ? `We returned ${formatPaise(refund.amountPaise)}. Your bank may take a few days to show it.`
      : `Your refund of ${formatPaise(refund.amountPaise)} is on its way.`
    : null;

  if (isWaiting) {
    return (
      <Notice>
        <strong className="block">Checking your payment</strong>
        This can take a few minutes. You can leave this page, and we will email you.
      </Notice>
    );
  }
  if (status === 'AWAITING_PAYMENT') {
    const isFailed = paymentStatus === 'FAILED';
    return (
      <Notice kind={isFailed ? 'error' : 'info'}>
        <strong className="block">
          {isFailed ? 'The payment did not go through' : orderStatusLabels[status]}
        </strong>
        {order.canPay
          ? `We are holding your delivery place until ${formatInstant(order.payBy)}.`
          : 'The time to pay has passed.'}
      </Notice>
    );
  }
  return (
    <Notice>
      <strong className="block">{orderStatusLabels[status]}</strong>
      {status === 'CONFIRMED' && `We received ${formatPaise(order.totalPaise)}.`}
      {status === 'EXPIRED' && !refund && 'This order was not paid in time, so it was not placed.'}
      {status === 'CANCELLED' && !refund && 'You were not charged.'}
      {refundText}
    </Notice>
  );
}

function CancelDialog({
  order,
  onDone,
  onClose,
}: {
  order: Order;
  onDone: (order: Order) => void;
  onClose: () => void;
}) {
  const cancel = useMutation({
    mutationFn: async () => orderSchema.parse(await apiSend('POST', `/orders/${order.id}/cancel`)),
    onSuccess: (next) => {
      onDone(next);
      onClose();
    },
  });
  return (
    <Dialog title="Cancel this order?" onClose={onClose}>
      <p className="text-muted-foreground">
        {order.paymentStatus === 'PAID'
          ? `We will return ${formatPaise(order.totalPaise)} to the way you paid.`
          : 'You have not paid for this order.'}
      </p>
      {cancel.isError && <Notice kind="error">{messageOf(cancel.error)}</Notice>}
      <div className="mt-6 flex justify-end gap-3">
        <Button variant="outline" onClick={onClose}>
          Keep order
        </Button>
        <Button variant="destructive" disabled={cancel.isPending} onClick={() => cancel.mutate()}>
          Yes, cancel it
        </Button>
      </div>
    </Dialog>
  );
}
