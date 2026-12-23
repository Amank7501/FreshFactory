import {
  canReport,
  formatDate,
  formatInstant,
  formatMinutes,
  formatPaise,
  formatQuantity,
  nextStep,
  orderEventLabels,
  orderSchema,
  orderStatusLabels,
  ticketStatusLabels,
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
import { RefundLines } from '../refund-lines.js';
import { useCustomer, usePublicConfig } from '../session.js';
import { Totals } from '../totals.js';
import { NotFoundPage } from './not-found.js';

const CHECK_EVERY_MS = 4000;
const REFRESH_EVERY_MS = 15_000;
/** While an order is on its way through preparation. */
const FOLLOW_EVERY_MS = 60_000;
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
      if (order?.refunds.some((r) => r.status !== 'COMPLETED')) return REFRESH_EVERY_MS;
      return order && nextStep(order.status) ? FOLLOW_EVERY_MS : false;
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
      const start = await startPayment(`/orders/${order.id}`);
      if (start.provider === 'test') {
        setIsTestOpen(true);
        return;
      }
      const result = await openRazorpay(start, `Order ${order.number}`, customer);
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
      {order.subscriptionId && (
        <Link
          to={`/plans/${order.subscriptionId}`}
          className="font-semibold text-primary underline"
        >
          Part of your plan
        </Link>
      )}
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
      <FollowUp order={order} />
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
          path={`/orders/${order.id}`}
          amountPaise={order.totalPaise}
          schema={orderSchema}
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
  const { status, paymentStatus, refunds, replacementFor } = order;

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
      {status === 'CONFIRMED' &&
        (replacementFor
          ? 'You have nothing to pay.'
          : order.subscriptionId
            ? `${formatPaise(order.totalPaise)} was taken from your balance.`
            : `We received ${formatPaise(order.totalPaise)}.`)}
      {status === 'PREPARING' && 'We are getting your order ready.'}
      {status === 'PACKED' && 'Your order is packed and waiting for delivery.'}
      {status === 'EXPIRED' &&
        refunds.length === 0 &&
        'This order was not paid in time, so it was not placed.'}
      {status === 'CANCELLED' && refunds.length === 0 && 'You were not charged.'}
      <RefundLines refunds={refunds} />
    </Notice>
  );
}

/** Linked replacements and tickets, and the way to report a problem while that is possible. */
function FollowUp({ order }: { order: Order }) {
  const { data: config } = usePublicConfig();
  const { replacementFor, replacements, tickets } = order;
  const hasOpenTicket = tickets.some((ticket) => ticket.status !== 'SOLVED');
  const wasConfirmed = order.paymentStatus === 'PAID' || replacementFor !== null;
  const isReportable =
    config !== undefined &&
    !hasOpenTicket &&
    canReport({ wasConfirmed, date: order.date }, config.support.reportDays, new Date());
  if (!isReportable && !replacementFor && replacements.length + tickets.length === 0) return null;
  const linkClass = 'font-semibold text-primary underline';
  return (
    <section className="mt-8 space-y-1" aria-labelledby="help-heading">
      <h2 id="help-heading" className="font-semibold">
        Help with this order
      </h2>
      {replacementFor && (
        <p>
          Free replacement for{' '}
          <Link to={`/orders/${replacementFor.id}`} className={linkClass}>
            {replacementFor.number}
          </Link>
        </p>
      )}
      {replacements.map((replacement) => (
        <p key={replacement.id}>
          Free replacement:{' '}
          <Link to={`/orders/${replacement.id}`} className={linkClass}>
            {replacement.number}
          </Link>
        </p>
      ))}
      {tickets.map((ticket) => (
        <p key={ticket.id}>
          Problem reported:{' '}
          <Link to={`/support/${ticket.id}`} className={linkClass}>
            {ticket.number}
          </Link>
          , {ticketStatusLabels[ticket.status].toLowerCase()}
        </p>
      ))}
      {isReportable && (
        <Link to={`/orders/${order.id}/report`} className={`inline-block py-1 ${linkClass}`}>
          Report a problem
        </Link>
      )}
    </section>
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
  const refundable =
    order.totalPaise - order.refunds.reduce((sum, refund) => sum + refund.amountPaise, 0);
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
          ? `We will return ${formatPaise(refundable)} to ${order.subscriptionId ? 'your balance' : 'the way you paid'}.`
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
