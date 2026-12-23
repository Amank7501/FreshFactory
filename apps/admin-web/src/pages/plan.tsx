import {
  addDays,
  adminChangeDeliverySchema,
  adminPauseSchema,
  adminSubscriptionSchema,
  businessDate,
  formatDate,
  formatInstant,
  formatMinutes,
  formatPaise,
  formatQuantity,
  formatWeekdays,
  hasPermission,
  planProblemLabels,
  planReasonSchema,
  subscriptionStatusLabels,
  type AdminSubscription,
  type PlanDelivery,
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
  TextField,
  useForm,
} from '@freshfactory/ui';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useParams } from 'react-router';
import { DialogButtons } from '../dialog-buttons.js';
import { Section } from '../section.js';
import { useStaff } from '../session.js';

const REASON_HINT = 'For staff only. The customer does not see it.';

type Send = (method: 'POST' | 'PUT', path: string, body: unknown) => Promise<void>;
type Open = 'pause' | 'cancel' | PlanDelivery | null;

export function PlanPage() {
  const { id = '' } = useParams();
  const canChange = hasPermission(useStaff().role, 'plans.change');
  const queryClient = useQueryClient();
  const [open, setOpen] = useState<Open>(null);
  const path = `/admin/subscriptions/${encodeURIComponent(id)}`;
  const query = useQuery({
    queryKey: ['plans', id],
    queryFn: ({ signal }) => apiGet(path, adminSubscriptionSchema, signal),
  });
  if (query.isPending) return <Loading />;
  if (query.isError) return <LoadError error={query.error} onRetry={() => void query.refetch()} />;

  const plan = query.data;
  const { product, address } = plan;
  const close = () => setOpen(null);
  const send: Send = async (method, change, body) => {
    const next = adminSubscriptionSchema.parse(await apiSend(method, `${path}${change}`, body));
    queryClient.setQueryData(['plans', id], next);
    void queryClient.invalidateQueries({ queryKey: ['plans', 'list'] });
    close();
  };
  return (
    <>
      <Link to="/plans" className="text-sm font-semibold text-primary underline">
        All plans
      </Link>
      <div className="mt-3 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold">Plan {plan.number}</h1>
          <p className="text-muted-foreground">{describeStatus(plan)}</p>
        </div>
        {canChange && plan.status !== 'CANCELLED' && (
          <div className="flex gap-3">
            {plan.status === 'ACTIVE' && (
              <Button variant="outline" onClick={() => setOpen('pause')}>
                {plan.resumeOn ? 'Change pause' : 'Pause'}
              </Button>
            )}
            <Button variant="ghost" className="text-destructive" onClick={() => setOpen('cancel')}>
              Cancel plan
            </Button>
          </div>
        )}
      </div>
      <div className="mt-8 grid gap-10 lg:grid-cols-2">
        <Section title="Each delivery">
          <p>
            {plan.quantity} x {product.name}, {formatQuantity(product.size, product.unit)}
          </p>
          <p className="text-muted-foreground">
            {formatWeekdays(plan.weekdays)}, {plan.slotName}, {formatMinutes(plan.startMinute)} to{' '}
            {formatMinutes(plan.endMinute)}
          </p>
          <p className="text-muted-foreground">
            {plan.deliveryPaise === null
              ? 'The product cannot be bought now'
              : `${formatPaise(plan.deliveryPaise)} from the balance, with delivery`}
          </p>
        </Section>
        <Section title="Customer">
          <Link
            to={`/customers/${plan.customerId}`}
            className="font-semibold text-primary underline"
          >
            {plan.customerName}
          </Link>
          {address ? (
            <>
              <p className="text-muted-foreground">
                {address.recipientName}, {address.phone}
              </p>
              <p className="text-muted-foreground">
                {[address.line1, address.line2, address.landmark, address.city]
                  .filter(Boolean)
                  .join(', ')}{' '}
                {address.pincode}
              </p>
            </>
          ) : (
            <p className="text-muted-foreground">The address was deleted.</p>
          )}
        </Section>
        <Section title="Coming deliveries">
          <Deliveries deliveries={plan.coming} onChange={canChange ? setOpen : undefined} />
        </Section>
        <Section title="Past deliveries">
          <Deliveries deliveries={plan.past} />
        </Section>
      </div>
      {open === 'pause' && <PauseDialog send={send} onClose={close} />}
      {open === 'cancel' && <CancelDialog send={send} onClose={close} />}
      {open !== null && typeof open === 'object' && (
        <DeliveryDialog delivery={open} send={send} onClose={close} />
      )}
    </>
  );
}

function describeStatus({ status, pausedFrom, resumeOn }: AdminSubscription): string {
  if (status === 'ACTIVE' && pausedFrom && resumeOn) {
    return `No deliveries from ${formatDate(pausedFrom)}, starting again on ${formatDate(resumeOn)}`;
  }
  return subscriptionStatusLabels[status];
}

function Deliveries({
  deliveries,
  onChange,
}: {
  deliveries: PlanDelivery[];
  onChange?: (delivery: PlanDelivery) => void;
}) {
  if (deliveries.length === 0) return <p className="text-muted-foreground">None.</p>;
  return (
    <ul className="divide-y divide-border">
      {deliveries.map((delivery) => (
        <li
          key={delivery.date}
          className="flex min-h-11 items-center justify-between gap-4 py-2 text-sm"
        >
          <span>
            {formatDate(delivery.date)}, {delivery.quantity}{' '}
            {delivery.quantity === 1 ? 'pack' : 'packs'}.{' '}
            <span className="text-muted-foreground">{describeDelivery(delivery)}</span>
            {delivery.order && (
              <Link
                to={`/orders/${delivery.order.id}`}
                className="font-semibold text-primary underline"
              >
                {delivery.order.number}
              </Link>
            )}
          </span>
          {onChange && delivery.canChange && (
            <Button
              variant="ghost"
              className="px-0"
              aria-label={`${delivery.status === 'SKIPPED' ? 'Bring back' : 'Skip'} ${formatDate(delivery.date)}`}
              onClick={() => onChange(delivery)}
            >
              {delivery.status === 'SKIPPED' ? 'Bring back' : 'Skip'}
            </Button>
          )}
        </li>
      ))}
    </ul>
  );
}

function describeDelivery({ status, problem, order, cutoffAt }: PlanDelivery): string {
  if (order) return '';
  if (status === 'SKIPPED') return 'Skipped';
  const why = problem && planProblemLabels[problem];
  if (status === 'MISSED') return `Not made${why ? `: ${why.toLowerCase()}` : ''}`;
  return why ? `Waiting: ${why.toLowerCase()}` : `Planned, closes ${formatInstant(cutoffAt)}`;
}

function DeliveryDialog({
  delivery,
  send,
  onClose,
}: {
  delivery: PlanDelivery;
  send: Send;
  onClose: () => void;
}) {
  const skip = delivery.status !== 'SKIPPED';
  const form = useForm(
    adminChangeDeliverySchema,
    (values) => send('PUT', `/deliveries/${delivery.date}`, values),
    (values) => ({ ...values, skip }),
  );
  const date = formatDate(delivery.date);
  return (
    <Dialog title={skip ? `Skip ${date}?` : `Bring back ${date}?`} onClose={onClose}>
      <form {...form.formProps} className="space-y-5">
        {form.formError && <Notice kind="error">{form.formError}</Notice>}
        <TextAreaField label="Reason" name="reason" hint={REASON_HINT} error={form.errors.reason} />
        <DialogButtons onClose={onClose}>
          <Button type="submit" disabled={form.isSubmitting}>
            {skip ? 'Skip it' : 'Bring it back'}
          </Button>
        </DialogButtons>
      </form>
    </Dialog>
  );
}

function PauseDialog({ send, onClose }: { send: Send; onClose: () => void }) {
  const form = useForm(adminPauseSchema, (values) => send('POST', '/pause', values));
  const tomorrow = addDays(businessDate(new Date()), 1);
  return (
    <Dialog title="Pause this plan" onClose={onClose}>
      <form {...form.formProps} className="space-y-5">
        {form.formError && <Notice kind="error">{form.formError}</Notice>}
        <TextField
          label="First day without a delivery"
          name="from"
          type="date"
          min={tomorrow}
          defaultValue={tomorrow}
          hint="A delivery that has already closed still goes out."
          error={form.errors.from}
        />
        <TextField
          label="Start again on"
          name="until"
          type="date"
          min={addDays(tomorrow, 1)}
          error={form.errors.until}
        />
        <TextAreaField label="Reason" name="reason" hint={REASON_HINT} error={form.errors.reason} />
        <DialogButtons onClose={onClose}>
          <Button type="submit" disabled={form.isSubmitting}>
            Pause plan
          </Button>
        </DialogButtons>
      </form>
    </Dialog>
  );
}

function CancelDialog({ send, onClose }: { send: Send; onClose: () => void }) {
  const form = useForm(planReasonSchema, (values) => send('POST', '/cancel', values));
  return (
    <Dialog title="Cancel this plan?" onClose={onClose}>
      <form {...form.formProps} className="space-y-5">
        <p className="text-muted-foreground">
          This cannot be undone. Orders already made still go out, and the money stays in the
          customer's balance.
        </p>
        {form.formError && <Notice kind="error">{form.formError}</Notice>}
        <TextAreaField label="Reason" name="reason" hint={REASON_HINT} error={form.errors.reason} />
        <DialogButtons onClose={onClose}>
          <Button type="submit" variant="destructive" disabled={form.isSubmitting}>
            Yes, cancel it
          </Button>
        </DialogButtons>
      </form>
    </Dialog>
  );
}
