import {
  addDays,
  businessDate,
  dashboardSchema,
  formatDate,
  formatPaise,
  formatQuantity,
  hasPermission,
  packStatusLabels,
  salesRangeSchema,
  salesSchema,
  type Dashboard,
  type DashboardDay,
} from '@freshfactory/contracts';
import { apiGet, Button, LoadError, Loading, TextField, useForm } from '@freshfactory/ui';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router';
import { useBatchOverview } from '../batches.js';
import { useMilkOverview } from '../milk.js';
import { useStaff } from '../session.js';
import { packCount, useStockOverview } from '../stock.js';

const REFRESH_EVERY_MS = 60_000;

export function HomePage() {
  const staff = useStaff();
  const canSeeWork = hasPermission(staff.role, 'orders.view');
  const canSeeMilk = hasPermission(staff.role, 'farmers.view');
  return (
    <>
      <h1 className="text-2xl font-bold">Hello, {staff.name}</h1>
      {canSeeMilk && <Milk />}
      {hasPermission(staff.role, 'batches.view') && (
        <>
          <Batches />
          <Stock />
        </>
      )}
      {canSeeWork && <Work canOpenTickets={hasPermission(staff.role, 'tickets.handle')} />}
      {!canSeeWork && !canSeeMilk && (
        <p className="mt-2 text-muted-foreground">
          Your account is ready. The screens for your role will appear in the menu above.
        </p>
      )}
      {hasPermission(staff.role, 'sales.view') && <SalesSummary />}
    </>
  );
}

/** What is waiting at the collection point, for everyone who works with milk. */
function Milk() {
  const { data } = useMilkOverview();
  if (!data) return null;
  const { waiting, held, days, expiringDocuments } = data;
  const today = businessDate(new Date());
  const short = days.flatMap(({ date, neededMl, acceptedMl }) =>
    neededMl !== null && neededMl > acceptedMl ? [{ date, ml: neededMl - acceptedMl }] : [],
  );
  return (
    <section className="mt-6" aria-labelledby="milk-heading">
      <h2 id="milk-heading" className="text-lg font-semibold">
        Milk
      </h2>
      <ul className="mt-2 space-y-1">
        <li>
          <Link to="/collections?status=RECORDED" className="underline">
            {waiting === 1 ? '1 collection' : `${waiting} collections`} waiting for a decision
          </Link>
        </li>
        {held > 0 && (
          <li>
            <Link to="/collections?status=HELD" className="underline">
              {held === 1 ? '1 collection' : `${held} collections`} on hold
            </Link>
          </li>
        )}
        {short.map(({ date, ml }) => (
          <li key={date} className="text-destructive">
            <Link to="/collections" className="underline">
              {formatQuantity(ml, 'ML')} still short for {formatDate(date)}
            </Link>
          </li>
        ))}
        {expiringDocuments.map(({ farmerId, farmerName, label, expiresOn }) => (
          <li key={`${farmerId} ${label} ${expiresOn}`} className="text-destructive">
            <Link to={`/farmers/${farmerId}`} className="underline">
              {farmerName}: {label} {expiresOn < today ? 'expired on' : 'expires on'}{' '}
              {formatDate(expiresOn)}
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Problems first. Counts of zero are left out, except for packs waiting. */
function Batches() {
  const { data } = useBatchOverview();
  if (!data) return null;
  const { waiting, held, openRecalls, blockedPacks, expiringLicences } = data;
  const today = businessDate(new Date());
  const items = [
    { count: openRecalls, text: 'open recalls', to: '/recalls', isProblem: true },
    { count: held, text: 'pack batches on hold', to: '/batches?status=HELD', isProblem: true },
  ].filter((item) => item.count > 0);
  return (
    <section className="mt-6" aria-labelledby="batches-heading">
      <h2 id="batches-heading" className="text-lg font-semibold">
        Batches
      </h2>
      <ul className="mt-2 space-y-1">
        {blockedPacks.map(({ number, status }) => (
          <li key={number} className="text-destructive">
            {packStatusLabels[status]} packs are in orders to deliver:{' '}
            <Link to={`/recalls?number=${number}`} className="font-semibold underline">
              {number}
            </Link>
          </li>
        ))}
        {[
          ...items,
          {
            count: waiting,
            text: 'pack batches waiting for release',
            to: '/batches?status=WAITING',
            isProblem: false,
          },
        ].map(({ count, text, to, isProblem }) => (
          <li key={text} className={isProblem ? 'text-destructive' : undefined}>
            <span className="inline-block min-w-8 font-semibold tabular-nums">{count}</span>
            <Link to={to} className="underline">
              {text}
            </Link>
          </li>
        ))}
        {expiringLicences.map(({ id, name, expiresOn }) => (
          <li key={id} className="text-destructive">
            {name}: licence {expiresOn < today ? 'expired on' : 'expires on'}{' '}
            {formatDate(expiresOn)}
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Only what needs someone's action. */
function Stock() {
  const { data } = useStockOverview();
  if (!data) return null;
  const { missing, expiredPacks, expiringPacks, lowMaterials } = data;
  if (missing.length + expiredPacks + expiringPacks + lowMaterials.length === 0) return null;
  return (
    <section className="mt-6" aria-labelledby="stock-heading">
      <h2 id="stock-heading" className="text-lg font-semibold">
        Stock
      </h2>
      <ul className="mt-2 space-y-1">
        {missing.map((line) => (
          <li key={`${line.date} ${line.packId}`} className="text-destructive">
            {formatDate(line.date)}: {line.missing} x {line.name},{' '}
            {formatQuantity(line.size, line.unit)}{' '}
            <Link to="/stock/plan" className="underline">
              missing
            </Link>
          </li>
        ))}
        {expiredPacks > 0 && (
          <li className="text-destructive">
            <Link to="/stock" className="underline">
              {packCount(expiredPacks)} expired and still in stock
            </Link>
          </li>
        )}
        {expiringPacks > 0 && (
          <li>
            <Link to="/stock" className="underline">
              {packCount(expiringPacks)} free that expire soon
            </Link>
          </li>
        )}
        {lowMaterials.length > 0 && (
          <li>
            <Link to="/stock/materials" className="underline">
              Running low: {lowMaterials.join(', ')}
            </Link>
          </li>
        )}
      </ul>
    </section>
  );
}

function Work({ canOpenTickets }: { canOpenTickets: boolean }) {
  const query = useQuery({
    queryKey: ['dashboard'],
    queryFn: ({ signal }) => apiGet('/admin/dashboard', dashboardSchema, signal),
    refetchInterval: REFRESH_EVERY_MS,
  });
  if (query.isPending) return <Loading />;
  if (!query.data) return <LoadError error={query.error} onRetry={() => void query.refetch()} />;
  const { today, tomorrow } = query.data;
  return (
    <>
      <Attention dashboard={query.data} canOpenTickets={canOpenTickets} />
      <Day title="Today" day={today} />
      <Day title="Tomorrow" day={tomorrow} />
    </>
  );
}

/** Only what needs someone's action. Nothing is shown for a count of zero. */
function Attention({
  dashboard,
  canOpenTickets,
}: {
  dashboard: Dashboard;
  canOpenTickets: boolean;
}) {
  const {
    overdue,
    openTickets,
    urgentTickets,
    refundRequests,
    delayedRefunds,
    awaitingPayment,
    balanceReturns,
    lateDeliveries,
  } = dashboard;
  const tickets = canOpenTickets ? '/tickets' : undefined;
  const items = [
    { count: overdue, text: 'due before today and not marked delivered', isProblem: true },
    { count: urgentTickets, text: 'urgent tickets', to: tickets, isProblem: true },
    {
      count: lateDeliveries,
      text: 'plan deliveries past their closing time and not ordered yet',
      isProblem: true,
    },
    { count: delayedRefunds, text: 'refunds delayed at the payment provider', isProblem: true },
    { count: openTickets, text: 'tickets to solve', to: tickets },
    {
      count: refundRequests,
      text: 'refund requests waiting for a decision',
      to: canOpenTickets ? '/refund-requests' : undefined,
    },
    {
      count: balanceReturns,
      text: 'requests to return balance money',
      to: canOpenTickets ? '/balance-returns' : undefined,
    },
    {
      count: awaitingPayment,
      text: 'orders awaiting payment',
      to: '/orders?status=AWAITING_PAYMENT',
    },
  ].filter((item) => item.count > 0);
  return (
    <section className="mt-6" aria-labelledby="attention-heading">
      <h2 id="attention-heading" className="text-lg font-semibold">
        Needs attention
      </h2>
      {items.length === 0 && <p className="mt-1 text-muted-foreground">Nothing right now.</p>}
      <ul className="mt-2 space-y-1">
        {items.map(({ count, text, to, isProblem }) => (
          <li key={text} className={isProblem ? 'text-destructive' : undefined}>
            <span className="inline-block min-w-8 font-semibold tabular-nums">{count}</span>
            {to ? (
              <Link to={to} className="underline">
                {text}
              </Link>
            ) : (
              text
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

const steps = [
  { key: 'confirmed', label: 'Confirmed' },
  { key: 'preparing', label: 'Preparing' },
  { key: 'packed', label: 'Packed' },
  { key: 'delivered', label: 'Delivered' },
] as const;

function Day({ title, day }: { title: string; day: DashboardDay }) {
  const due = steps.reduce((sum, { key }) => sum + day[key], 0);
  const headingId = `day-${day.date}`;
  return (
    <section className="mt-10" aria-labelledby={headingId}>
      <div className="flex flex-wrap items-baseline justify-between gap-4">
        <h2 id={headingId} className="text-lg font-semibold">
          {title}, {formatDate(day.date)}
        </h2>
        {due > 0 && (
          <Link
            to={`/preparation?date=${day.date}`}
            className="text-sm font-semibold text-primary underline"
          >
            Preparation list
          </Link>
        )}
      </div>
      <p className="text-muted-foreground">
        {due === 1 ? '1 order' : `${due} orders`} due
        {day.cancelled > 0 && `, ${day.cancelled} cancelled`}
      </p>
      {day.slots.length > 0 && (
        <div className="mt-2 overflow-x-auto">
          <table className="w-full min-w-xl text-left text-sm">
            <thead className="border-b border-border text-muted-foreground">
              <tr>
                <th className="py-2 font-medium">Delivery</th>
                {steps.map(({ key, label }) => (
                  <th key={key} className="w-28 py-2 text-right font-medium">
                    {label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {day.slots.map((slot) => (
                <tr key={slot.slotId}>
                  <td className="py-2">
                    <Link
                      to={`/orders?${new URLSearchParams({ date: day.date, slotId: slot.slotId })}`}
                      className="font-semibold text-primary underline"
                    >
                      {slot.zoneName}, {slot.slotName}
                    </Link>
                  </td>
                  {steps.map(({ key }) => (
                    <td key={key} className="py-2 text-right tabular-nums">
                      {slot[key]}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

function SalesSummary() {
  const today = businessDate(new Date());
  const [range, setRange] = useState({ from: addDays(today, -6), to: today });
  const form = useForm(salesRangeSchema, async (values) => setRange(values));
  const sales = useQuery({
    queryKey: ['dashboard', 'sales', range],
    queryFn: ({ signal }) =>
      apiGet(`/admin/sales?${new URLSearchParams(range)}`, salesSchema, signal),
  });
  return (
    <section className="mt-12 max-w-2xl" aria-labelledby="sales-heading">
      <h2 id="sales-heading" className="text-lg font-semibold">
        Sales
      </h2>
      <form {...form.formProps} className="mt-3 flex flex-wrap items-end gap-3">
        <TextField
          label="From"
          name="from"
          type="date"
          defaultValue={range.from}
          error={form.errors.from}
        />
        <TextField
          label="To"
          name="to"
          type="date"
          defaultValue={range.to}
          error={form.errors.to}
        />
        <Button type="submit" variant="outline">
          Show
        </Button>
      </form>
      {sales.isPending && <Loading />}
      {sales.isError && <LoadError error={sales.error} onRetry={() => void sales.refetch()} />}
      {sales.data && (
        <dl className="mt-5 divide-y divide-border border-y border-border">
          <Amount
            label="Sales"
            note={`Payments received: ${sales.data.payments}`}
            paise={sales.data.salesPaise}
          />
          <Amount
            label="Refunds"
            note={`Refunds completed: ${sales.data.refunds}`}
            paise={sales.data.refundsPaise}
          />
          <Amount label="Net" note="Sales minus refunds" paise={sales.data.netPaise} />
          <Amount
            label="Held in balances now"
            note="Customers' money for coming plan deliveries, not sales"
            paise={sales.data.balancesPaise}
          />
        </dl>
      )}
    </section>
  );
}

function Amount({ label, note, paise }: { label: string; note: string; paise: number }) {
  return (
    <div className="flex items-center justify-between gap-4 py-3">
      <dt>
        <span className="font-medium">{label}</span>
        <span className="block text-sm text-muted-foreground">{note}</span>
      </dt>
      <dd className="text-lg font-semibold tabular-nums">{formatPaise(paise)}</dd>
    </div>
  );
}
