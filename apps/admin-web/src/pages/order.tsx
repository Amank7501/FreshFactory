import {
  adminOrderSchema,
  cancelOrderSchema,
  formatDate,
  formatInstant,
  formatMinutes,
  formatPaise,
  formatQuantity,
  hasPermission,
  orderEventLabels,
  orderStatusLabels,
  paymentStatusLabels,
  type AdminOrder,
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
import { useState, type ReactNode } from 'react';
import { Link, useParams } from 'react-router';
import { DialogButtons } from '../dialog-buttons.js';
import { useStaff } from '../session.js';

const refundLabels = {
  PENDING: 'Refund started',
  COMPLETED: 'Refund completed',
  FAILED: 'Refund delayed, trying again automatically',
};

export function OrderPage() {
  const { id = '' } = useParams();
  const canCancel = hasPermission(useStaff().role, 'orders.cancel');
  const [isCancelling, setIsCancelling] = useState(false);
  const query = useQuery({
    queryKey: ['orders', id],
    queryFn: ({ signal }) =>
      apiGet(`/admin/orders/${encodeURIComponent(id)}`, adminOrderSchema, signal),
    refetchInterval: ({ state }) =>
      state.data?.refund && state.data.refund.status !== 'COMPLETED' ? 10_000 : false,
  });
  if (query.isPending) return <Loading />;
  if (query.isError) return <LoadError error={query.error} onRetry={() => void query.refetch()} />;

  const order = query.data;
  const { address, customer, refund } = order;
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
        {canCancel && order.canCancel && (
          <Button variant="destructive" onClick={() => setIsCancelling(true)}>
            Cancel order
          </Button>
        )}
      </div>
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
        <Section title="Payment">
          <p>
            {paymentStatusLabels[order.paymentStatus]}
            {order.paidAt && `, ${formatInstant(order.paidAt)}`}
          </p>
          {order.paymentReference && (
            <p className="text-sm break-all text-muted-foreground">
              Reference {order.paymentReference}
            </p>
          )}
          {refund && (
            <div className="mt-3">
              <p>
                {refundLabels[refund.status]}, {formatPaise(refund.amountPaise)}
              </p>
              {refund.reference && (
                <p className="text-sm break-all text-muted-foreground">
                  Reference {refund.reference}
                </p>
              )}
              {refund.lastError && <p className="text-sm text-destructive">{refund.lastError}</p>}
            </div>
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
          <p>{customer.name}</p>
          <p className="text-muted-foreground">{customer.email}</p>
          <p className="text-muted-foreground">{customer.phone}</p>
        </Section>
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
      {isCancelling && <CancelDialog order={order} onClose={() => setIsCancelling(false)} />}
    </>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section aria-label={title}>
      <h2 className="mb-2 text-lg font-semibold">{title}</h2>
      {children}
    </section>
  );
}

function CancelDialog({ order, onClose }: { order: AdminOrder; onClose: () => void }) {
  const queryClient = useQueryClient();
  const isPaid = order.paymentStatus === 'PAID';
  const form = useForm(cancelOrderSchema, async (values) => {
    const next = adminOrderSchema.parse(
      await apiSend('POST', `/admin/orders/${order.id}/cancel`, values),
    );
    queryClient.setQueryData(['orders', order.id], next);
    void queryClient.invalidateQueries({ queryKey: ['orders', 'list'] });
    onClose();
  });
  return (
    <Dialog title={`Cancel order ${order.number}?`} onClose={onClose}>
      <form {...form.formProps} className="space-y-5">
        <p className="text-muted-foreground">
          {isPaid
            ? `The customer gets ${formatPaise(order.totalPaise)} back and an email.`
            : 'This order is not paid. The customer gets an email.'}{' '}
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
            {isPaid ? 'Cancel and refund' : 'Cancel it'}
          </Button>
        </DialogButtons>
      </form>
    </Dialog>
  );
}
