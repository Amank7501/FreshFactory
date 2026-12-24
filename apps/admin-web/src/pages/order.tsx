import {
  adminOrderSchema,
  cancelOrderSchema,
  formatDate,
  formatInstant,
  formatMinutes,
  formatPaise,
  formatQuantity,
  hasPermission,
  isReplaceable,
  nextStep,
  orderEventLabels,
  orderStatusLabels,
  paymentStatusLabels,
  previousStep,
  stepProblem,
  ticketStatusLabels,
  type AdminOrder,
  type PreparationStep,
} from '@freshfactory/contracts';
import {
  apiGet,
  apiSend,
  Button,
  Dialog,
  LoadError,
  Loading,
  Notice,
  TextAreaField,
  useForm,
} from '@freshfactory/ui';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useParams } from 'react-router';
import { DialogButtons } from '../dialog-buttons.js';
import { OrderPacks } from '../pack-links.js';
import { RefundRequestDialog, ReplacementDialog, StepDialog } from '../order-dialogs.js';
import { Section } from '../section.js';
import { useStaff } from '../session.js';

const refundLabels = {
  PENDING: 'Refund started',
  COMPLETED: 'Refund completed',
  FAILED: 'Refund delayed, trying again automatically',
};

export function OrderPage() {
  const { id = '' } = useParams();
  const { role } = useStaff();
  const [open, setOpen] = useState<
    'cancel' | 'refund' | 'replace' | { to: PreparationStep; isUndo: boolean } | null
  >(null);
  const query = useQuery({
    queryKey: ['orders', id],
    queryFn: ({ signal }) =>
      apiGet(`/admin/orders/${encodeURIComponent(id)}`, adminOrderSchema, signal),
    refetchInterval: ({ state }) =>
      state.data?.refunds.some((r) => r.status !== 'COMPLETED') ? 10_000 : false,
  });
  if (query.isPending) return <Loading />;
  if (query.isError) return <LoadError error={query.error} onRetry={() => void query.refetch()} />;

  const order = query.data;
  const { address, customer, status } = order;
  const next = nextStep(status);
  const previous = previousStep(status);
  const problem = next && stepProblem(order, new Date());
  const canPrepare = hasPermission(role, 'orders.prepare');
  const close = () => setOpen(null);
  return (
    <>
      <Link to="/orders" className="text-sm font-semibold text-primary underline">
        All orders
      </Link>
      <div className="mt-3 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold">Order {order.number}</h1>
          <p className="text-muted-foreground">
            {orderStatusLabels[order.status]}, placed {formatInstant(order.placedAt)}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          {canPrepare && previous && (
            <Button variant="ghost" onClick={() => setOpen({ to: previous, isUndo: true })}>
              Undo last step
            </Button>
          )}
          {hasPermission(role, 'tickets.handle') &&
            order.refundablePaise > 0 &&
            !order.pendingRefundRequest && (
              <Button variant="outline" onClick={() => setOpen('refund')}>
                Ask for a refund
              </Button>
            )}
          {hasPermission(role, 'orders.replace') && isReplaceable(status) && (
            <Button variant="outline" onClick={() => setOpen('replace')}>
              Send a replacement
            </Button>
          )}
          {hasPermission(role, 'orders.cancel') && order.canCancel && (
            <Button variant="ghost" className="text-destructive" onClick={() => setOpen('cancel')}>
              Cancel order
            </Button>
          )}
          {canPrepare && next && !problem && (
            <Button onClick={() => setOpen({ to: next, isUndo: false })}>
              Mark as {orderStatusLabels[next].toLowerCase()}
            </Button>
          )}
        </div>
      </div>
      {canPrepare && problem && <p className="mt-2 text-sm text-muted-foreground">{problem}</p>}
      {order.replacementFor && (
        <p className="mt-4">
          Free replacement for{' '}
          <Link
            to={`/orders/${order.replacementFor.id}`}
            className="font-semibold text-primary underline"
          >
            {order.replacementFor.number}
          </Link>
        </p>
      )}
      <div className="mt-8 grid gap-10 lg:grid-cols-2">
        <Section title="Items">
          <ul className="divide-y divide-border border-y border-border">
            {order.items.map((item) => (
              <li key={item.packId} className="flex justify-between gap-4 py-2">
                <span>
                  {item.quantity} x {item.name}, {formatQuantity(item.size, item.unit)}
                </span>
                <span>{formatPaise(item.pricePaise * item.quantity)}</span>
              </li>
            ))}
            <li className="flex justify-between py-2 text-muted-foreground">
              <span>Delivery fee</span>
              <span>{formatPaise(order.deliveryFeePaise)}</span>
            </li>
            <li className="flex justify-between py-2 font-semibold">
              <span>Total</span>
              <span>{formatPaise(order.totalPaise)}</span>
            </li>
          </ul>
        </Section>
        {hasPermission(role, 'batches.view') && <OrderPacks orderId={id} />}
        <Section title="Payment">
          <p>
            {order.replacementFor ? 'Nothing to pay' : paymentStatusLabels[order.paymentStatus]}
            {order.paidAt && `, ${formatInstant(order.paidAt)}`}
          </p>
          {order.subscriptionId && (
            <p>
              From the customer's balance, for{' '}
              <Link
                to={`/plans/${order.subscriptionId}`}
                className="font-semibold text-primary underline"
              >
                their plan
              </Link>
            </p>
          )}
          {order.paymentReference && (
            <p className="text-sm break-all text-muted-foreground">
              Reference {order.paymentReference}
            </p>
          )}
          {order.refunds.map((refund) => (
            <div key={refund.id} className="mt-3">
              <p>
                {refund.toBalance ? 'Returned to the balance' : refundLabels[refund.status]},{' '}
                {formatPaise(refund.amountPaise)}
              </p>
              {refund.reference && (
                <p className="text-sm break-all text-muted-foreground">
                  Reference {refund.reference}
                </p>
              )}
              {refund.lastError && <p className="text-sm text-destructive">{refund.lastError}</p>}
            </div>
          ))}
          {order.pendingRefundRequest && (
            <p className="mt-3">
              {formatPaise(order.pendingRefundRequest.amountPaise)} refund{' '}
              {hasPermission(role, 'tickets.handle') ? (
                <Link to="/refund-requests" className="font-semibold text-primary underline">
                  waiting for a decision
                </Link>
              ) : (
                'waiting for a decision'
              )}
            </p>
          )}
        </Section>
        <Section title="Delivery">
          <p>
            {formatDate(order.date)}, {order.slotName}, {formatMinutes(order.startMinute)} to{' '}
            {formatMinutes(order.endMinute)}
          </p>
          <p className="text-muted-foreground">
            {order.zoneName}. Cutoff {formatInstant(order.cutoffAt)}.
          </p>
          <address className="mt-3 not-italic">
            {address.recipientName}, {address.phone}
            <br />
            {[address.line1, address.line2, address.landmark, address.city]
              .filter(Boolean)
              .join(', ')}{' '}
            {address.pincode}
          </address>
          {address.deliveryNotes && (
            <p className="mt-2 text-muted-foreground">Notes: {address.deliveryNotes}</p>
          )}
        </Section>
        <Section title="Customer">
          <Link to={`/customers/${customer.id}`} className="font-semibold text-primary underline">
            {customer.name}
          </Link>
          <p className="text-muted-foreground">{customer.email}</p>
          <p className="text-muted-foreground">{customer.phone}</p>
        </Section>
        {(order.tickets.length > 0 || order.replacements.length > 0) && (
          <Section title="Follow-up">
            <ul className="space-y-1">
              {order.tickets.map((ticket) => (
                <li key={ticket.id}>
                  Ticket{' '}
                  <Link
                    to={`/tickets/${ticket.id}`}
                    className="font-semibold text-primary underline"
                  >
                    {ticket.number}
                  </Link>
                  , {ticketStatusLabels[ticket.status].toLowerCase()}
                </li>
              ))}
              {order.replacements.map((replacement) => (
                <li key={replacement.id}>
                  Replacement{' '}
                  <Link
                    to={`/orders/${replacement.id}`}
                    className="font-semibold text-primary underline"
                  >
                    {replacement.number}
                  </Link>
                </li>
              ))}
            </ul>
          </Section>
        )}
        <Section title="History">
          <ol className="divide-y divide-border">
            {order.events.map((event) => (
              <li key={`${event.type}${event.at}`} className="py-2">
                <span className="flex justify-between gap-4">
                  <span>
                    {orderEventLabels[event.type]}
                    {event.staffName && ` by ${event.staffName}`}
                  </span>
                  <span className="text-muted-foreground">{formatInstant(event.at)}</span>
                </span>
                {event.reason && <span className="text-muted-foreground">{event.reason}</span>}
              </li>
            ))}
          </ol>
        </Section>
      </div>
      {open === 'cancel' && <CancelDialog order={order} onClose={close} />}
      {open !== null && typeof open === 'object' && (
        <StepDialog order={order} {...open} onClose={close} />
      )}
      {open === 'refund' && (
        <RefundRequestDialog
          orderId={order.id}
          refundablePaise={order.refundablePaise}
          onClose={close}
        />
      )}
      {open === 'replace' && <ReplacementDialog order={order} onClose={close} />}
    </>
  );
}

function CancelDialog({ order, onClose }: { order: AdminOrder; onClose: () => void }) {
  const queryClient = useQueryClient();
  const { refundablePaise } = order;
  const form = useForm(cancelOrderSchema, async (values) => {
    const next = adminOrderSchema.parse(
      await apiSend('POST', `/admin/orders/${order.id}/cancel`, values),
    );
    queryClient.setQueryData(['orders', order.id], next);
    void queryClient.invalidateQueries({ queryKey: ['orders', 'list'] });
    void queryClient.invalidateQueries({ queryKey: ['refund-requests'] });
    onClose();
  });
  return (
    <Dialog title={`Cancel order ${order.number}?`} onClose={onClose}>
      <form {...form.formProps} className="space-y-5">
        <p className="text-muted-foreground">
          {refundablePaise > 0
            ? `The customer gets ${formatPaise(refundablePaise)} back${order.subscriptionId ? ' in their balance' : ''} and an email.`
            : 'There is nothing to refund. The customer gets an email.'}{' '}
          This cannot be undone.
        </p>
        {form.formError && <Notice kind="error">{form.formError}</Notice>}
        <TextAreaField
          label="Reason"
          name="reason"
          hint="For staff only. The customer does not see it."
          error={form.errors.reason}
        />
        <DialogButtons onClose={onClose}>
          <Button type="submit" variant="destructive" disabled={form.isSubmitting}>
            {refundablePaise > 0 ? 'Cancel and refund' : 'Cancel it'}
          </Button>
        </DialogButtons>
      </form>
    </Dialog>
  );
}
