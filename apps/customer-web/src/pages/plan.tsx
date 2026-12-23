import {
  addDays,
  businessDate,
  changeDeliverySchema,
  formatDate,
  formatInstant,
  formatMinutes,
  formatPaise,
  formatQuantity,
  formatWeekdays,
  pauseSchema,
  planProblemLabels,
  subscriptionSchema,
  updateSubscriptionSchema,
  type ChangeDelivery,
  type PlanDelivery,
  type Subscription,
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
  TextField,
  useForm,
} from '@freshfactory/ui';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useParams } from 'react-router';
import { useBalance } from '../balance.js';
import { PlanForm } from '../plan-form.js';
import { usePublicConfig } from '../session.js';
import { NotFoundPage } from './not-found.js';

/** Cutoffs pass and orders appear while the page is open. */
const REFRESH_EVERY_MS = 60_000;
type Open = 'change' | 'pause' | 'cancel' | PlanDelivery | null;

export function PlanPage() {
  const { id = '' } = useParams();
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: ['plans', id],
    queryFn: ({ signal }) =>
      apiGet(`/subscriptions/${encodeURIComponent(id)}`, subscriptionSchema, signal),
    refetchInterval: REFRESH_EVERY_MS,
  });
  if (query.isPending) return <Loading />;
  if (!query.data) {
    if (query.error instanceof ApiError && query.error.status === 404) return <NotFoundPage />;
    return <LoadError error={query.error} onRetry={() => void query.refetch()} />;
  }
  return (
    <PlanDetail
      plan={query.data}
      send={async (method, path, body) => {
        const next = subscriptionSchema.parse(
          await apiSend(method, `/subscriptions/${id}${path}`, body),
        );
        queryClient.setQueryData(['plans', id], next);
        void queryClient.invalidateQueries({ queryKey: ['plans'], exact: true });
      }}
    />
  );
}

type Send = (method: 'POST' | 'PUT' | 'PATCH', path: string, body?: unknown) => Promise<void>;

function PlanDetail({ plan, send }: { plan: Subscription; send: Send }) {
  const [open, setOpen] = useState<Open>(null);
  const close = () => setOpen(null);
  const resume = useMutation({ mutationFn: () => send('POST', '/resume') });
  const { product, status } = plan;
  const isPausePlanned = plan.resumeOn !== null;

  if (open === 'change') {
    return (
      <>
        <h1 className="text-2xl font-bold">Change your plan</h1>
        <p className="mt-2 text-muted-foreground">
          This applies to every delivery that has not closed yet. Dates you skipped stay skipped.
        </p>
        <PlanForm
          schema={updateSubscriptionSchema}
          initial={{ ...plan, addressId: plan.addressId ?? undefined }}
          pricePaise={product.pricePaise}
          submitLabel="Save changes"
          onClose={close}
          onSave={async (values) => {
            await send('PATCH', '', values);
            close();
          }}
        />
      </>
    );
  }
  return (
    <>
      <Link to="/plans" className="text-sm font-semibold text-primary underline">
        All plans
      </Link>
      <h1 className="mt-3 text-2xl font-bold">
        {plan.quantity} x {product.name}, {formatQuantity(product.size, product.unit)}
      </h1>
      <p className="mt-1 text-muted-foreground">Plan {plan.number}</p>
      <div className="mt-4 space-y-4">
        <PlanNotice plan={plan} />
        {resume.isError && <Notice kind="error">{messageOf(resume.error)}</Notice>}
      </div>
      <dl className="mt-6 space-y-3">
        <Fact label="Days">
          {formatWeekdays(plan.weekdays)}, {plan.slotName}, {formatMinutes(plan.startMinute)} to{' '}
          {formatMinutes(plan.endMinute)}
        </Fact>
        {plan.address && (
          <Fact label="Address">
            {plan.address.recipientName}, {plan.address.line1}, {plan.address.city}{' '}
            {plan.address.pincode}
          </Fact>
        )}
        <Fact label="Each delivery">
          {plan.deliveryPaise === null
            ? 'This product cannot be bought now'
            : `${formatPaise(plan.deliveryPaise)} from your balance`}
        </Fact>
      </dl>
      {status !== 'CANCELLED' && (
        <div className="mt-6 flex flex-wrap gap-3">
          {(status === 'PAUSED' || isPausePlanned) && (
            <Button disabled={resume.isPending} onClick={() => resume.mutate()}>
              {status === 'PAUSED' ? 'Resume deliveries' : 'Remove pause'}
            </Button>
          )}
          <Button variant="outline" onClick={() => setOpen('change')}>
            Change plan
          </Button>
          {status === 'ACTIVE' && !isPausePlanned && (
            <Button variant="outline" onClick={() => setOpen('pause')}>
              Pause
            </Button>
          )}
          <Button variant="ghost" className="text-destructive" onClick={() => setOpen('cancel')}>
            Cancel plan
          </Button>
        </div>
      )}
      <Deliveries
        title="Coming deliveries"
        empty="No deliveries are planned."
        deliveries={plan.coming}
        onChange={setOpen}
      />
      {plan.past.length > 0 && <Deliveries title="Past deliveries" deliveries={plan.past} />}
      {open === 'pause' && <PauseDialog send={send} onClose={close} />}
      {open === 'cancel' && <CancelDialog send={send} onClose={close} />}
      {open !== null && typeof open === 'object' && (
        <DeliveryDialog delivery={open} send={send} onClose={close} />
      )}
    </>
  );
}

function Fact({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <dt className="font-semibold">{label}</dt>
      <dd className="text-muted-foreground">{children}</dd>
    </div>
  );
}

function PlanNotice({ plan }: { plan: Subscription }) {
  const balance = useBalance();
  if (plan.status === 'CANCELLED') {
    return (
      <Notice>
        <strong className="block">Cancelled</strong>
        {plan.nextDate
          ? 'A delivery that had already closed still arrives.'
          : 'No more deliveries will come.'}
      </Notice>
    );
  }
  const addMoney = (
    <Link to="/balance" className="font-semibold underline">
      Add money
    </Link>
  );
  if (plan.status === 'PAUSED') {
    return (
      <Notice kind="error">
        <strong className="block">Paused</strong>
        Your balance was too low for several deliveries in a row. {addMoney}, then resume.
      </Notice>
    );
  }
  const next = plan.coming.find((d) => d.status === 'PLANNED');
  const isLow =
    next !== undefined &&
    plan.deliveryPaise !== null &&
    balance.data !== undefined &&
    balance.data.balancePaise < plan.deliveryPaise;
  return (
    <>
      {isLow && (
        <Notice kind="error">
          <strong className="block">Your balance is too low</strong>
          You have {formatPaise(balance.data.balancePaise)}. {addMoney} by{' '}
          {formatInstant(next.cutoffAt)} to get the delivery on {formatDate(next.date)}.
        </Notice>
      )}
      {plan.pausedFrom && plan.resumeOn && (
        <Notice>
          No deliveries from {formatDate(plan.pausedFrom)}. They start again on{' '}
          {formatDate(plan.resumeOn)}.
        </Notice>
      )}
    </>
  );
}

function Deliveries({
  title,
  empty,
  deliveries,
  onChange,
}: {
  title: string;
  empty?: string;
  deliveries: PlanDelivery[];
  onChange?: (delivery: PlanDelivery) => void;
}) {
  return (
    <section className="mt-8" aria-label={title}>
      <h2 className="text-lg font-semibold">{title}</h2>
      {deliveries.length === 0 && <p className="mt-1 text-muted-foreground">{empty}</p>}
      <ul className="mt-2 divide-y divide-border">
        {deliveries.map((delivery) => (
          <li key={delivery.date} className="flex min-h-14 items-center justify-between gap-4 py-2">
            <span>
              <span className="block font-medium">
                {formatDate(delivery.date)}
                {delivery.status !== 'SKIPPED' && `, ${delivery.quantity}`}
                {delivery.status !== 'SKIPPED' && (delivery.quantity === 1 ? ' pack' : ' packs')}
              </span>
              <DeliveryState delivery={delivery} />
            </span>
            {onChange && delivery.canChange && (
              <Button
                variant="outline"
                aria-label={`Change ${formatDate(delivery.date)}`}
                onClick={() => onChange(delivery)}
              >
                Change
              </Button>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

function DeliveryState({ delivery }: { delivery: PlanDelivery }) {
  const { status, problem, order, cutoffAt, canChange } = delivery;
  const className = 'block text-sm text-muted-foreground';
  if (order) {
    return (
      <Link to={`/orders/${order.id}`} className="text-sm font-semibold text-primary underline">
        Order {order.number}
      </Link>
    );
  }
  if (status === 'SKIPPED') return <span className={className}>Skipped</span>;
  if (status === 'MISSED') {
    return (
      <span className={className}>
        Not delivered{problem && `. ${planProblemLabels[problem]}`}. You were not charged.
      </span>
    );
  }
  if (problem) {
    return (
      <span className="block text-sm font-medium text-destructive">
        {planProblemLabels[problem]}. We keep trying until orders close.
      </span>
    );
  }
  return (
    <span className={className}>
      {canChange ? `Can change until ${formatInstant(cutoffAt)}` : 'Being ordered'}
    </span>
  );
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
  const path = `/deliveries/${delivery.date}`;
  const isSkipped = delivery.status === 'SKIPPED';
  const skip = useMutation({
    mutationFn: () => send('PUT', path, { skip: true } satisfies ChangeDelivery),
    onSuccess: onClose,
  });
  const form = useForm(
    changeDeliverySchema,
    async (values) => {
      await send('PUT', path, values);
      onClose();
    },
    (values) => ({ ...values, skip: false }),
  );
  return (
    <Dialog title={formatDate(delivery.date)} onClose={onClose}>
      <form {...form.formProps} className="space-y-5">
        {form.formError && <Notice kind="error">{form.formError}</Notice>}
        {skip.isError && <Notice kind="error">{messageOf(skip.error)}</Notice>}
        <TextField
          label="Packs on this day"
          name="quantity"
          type="number"
          min={1}
          defaultValue={delivery.quantity}
          hint="Your other days stay the same."
          error={form.errors.quantity}
        />
        <div className="flex flex-wrap gap-3">
          <Button type="submit" disabled={form.isSubmitting || skip.isPending}>
            {isSkipped ? 'Deliver on this day' : 'Save'}
          </Button>
          {!isSkipped && (
            <Button
              variant="outline"
              disabled={form.isSubmitting || skip.isPending}
              onClick={() => skip.mutate()}
            >
              Skip this day
            </Button>
          )}
          <Button variant="ghost" onClick={onClose}>
            Close
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

function PauseDialog({ send, onClose }: { send: Send; onClose: () => void }) {
  const maxDays = usePublicConfig().data?.subscriptions?.maxPauseDays;
  const today = businessDate(new Date());
  const form = useForm(pauseSchema, async (values) => {
    await send('POST', '/pause', values);
    onClose();
  });
  return (
    <Dialog title="Pause deliveries" onClose={onClose}>
      <form {...form.formProps} className="space-y-5">
        {form.formError && <Notice kind="error">{form.formError}</Notice>}
        <TextField
          label="First day without a delivery"
          name="from"
          type="date"
          min={addDays(today, 1)}
          defaultValue={addDays(today, 1)}
          hint="A delivery that has already closed still arrives."
          error={form.errors.from}
        />
        <TextField
          label="Start again on"
          name="until"
          type="date"
          min={addDays(today, 2)}
          max={maxDays && addDays(today, maxDays)}
          hint={maxDays && `Up to ${maxDays} days from today. We remind you before it starts.`}
          error={form.errors.until}
        />
        <div className="flex justify-end gap-3">
          <Button variant="outline" onClick={onClose}>
            Close
          </Button>
          <Button type="submit" disabled={form.isSubmitting}>
            Pause
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

function CancelDialog({ send, onClose }: { send: Send; onClose: () => void }) {
  const cancel = useMutation({ mutationFn: () => send('POST', '/cancel'), onSuccess: onClose });
  return (
    <Dialog title="Cancel this plan?" onClose={onClose}>
      <p className="text-muted-foreground">
        A delivery that has already closed still arrives. Your money stays in your balance, and you
        can ask for it back there.
      </p>
      {cancel.isError && <Notice kind="error">{messageOf(cancel.error)}</Notice>}
      <div className="mt-6 flex justify-end gap-3">
        <Button variant="outline" onClick={onClose}>
          Keep plan
        </Button>
        <Button variant="destructive" disabled={cancel.isPending} onClick={() => cancel.mutate()}>
          Yes, cancel it
        </Button>
      </div>
    </Dialog>
  );
}
