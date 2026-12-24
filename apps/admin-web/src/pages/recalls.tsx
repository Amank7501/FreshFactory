import {
  collectionStatusLabels,
  formatDate,
  formatInstant,
  formatQuantity,
  listOf,
  packStatusLabels,
  recallSummarySchema,
  traceQuerySchema,
  traceSchema,
} from '@freshfactory/contracts';
import { apiGet, Button, LoadError, Loading, messageOf, Notice, TextField } from '@freshfactory/ui';
import { useQuery } from '@tanstack/react-query';
import { Link, useSearchParams } from 'react-router';
import { AffectedOrders } from '../affected-orders.js';
import { RecallLinks } from '../quality-results.js';
import { Section } from '../section.js';

export function RecallsPage() {
  const [params, setParams] = useSearchParams();
  const number = traceQuerySchema.safeParse({ number: params.get('number') }).data?.number ?? '';
  const recalls = useQuery({
    queryKey: ['batches', 'recalls'],
    queryFn: ({ signal }) => apiGet('/admin/recalls', listOf(recallSummarySchema), signal),
  });
  return (
    <>
      <h1 className="text-2xl font-bold">Trace & recall</h1>
      <p className="text-muted-foreground">
        Find what a number is connected to. Start a recall from the page of the milk or the batch.
      </p>
      <form
        key={number}
        role="search"
        className="mt-6 flex max-w-xl items-end gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          const value = String(new FormData(event.currentTarget).get('number')).trim();
          setParams(value ? { number: value } : {});
        }}
      >
        <div className="grow">
          <TextField
            label="Milk, batch, pack, material or order number"
            name="number"
            defaultValue={number}
          />
        </div>
        <Button type="submit">Trace</Button>
      </form>
      {number && <TraceResult number={number} />}
      <div className="mt-12">
        <Section title="Recalls">
          {recalls.isPending && <Loading />}
          {recalls.isError && (
            <LoadError error={recalls.error} onRetry={() => void recalls.refetch()} />
          )}
          {recalls.data?.items.length === 0 && (
            <p className="text-muted-foreground">No recalls so far.</p>
          )}
          <ul className="divide-y divide-border">
            {recalls.data?.items.map((recall) => (
              <li key={recall.id} className="py-3">
                <Link to={`/recalls/${recall.id}`} className="font-semibold text-primary underline">
                  {recall.number}
                </Link>{' '}
                of {recall.sourceNumber}:{' '}
                <strong className={recall.open ? 'text-destructive' : undefined}>
                  {recall.open ? 'Open' : 'Closed'}
                </strong>
                <p className="text-sm text-muted-foreground">
                  {formatInstant(recall.startedAt)}. {recall.reason}
                </p>
              </li>
            ))}
          </ul>
        </Section>
      </div>
    </>
  );
}

function TraceResult({ number }: { number: string }) {
  const query = useQuery({
    queryKey: ['batches', 'trace', number],
    queryFn: ({ signal }) =>
      apiGet(`/admin/trace?${new URLSearchParams({ number })}`, traceSchema, signal),
    retry: false,
  });
  if (query.isPending) return <Loading />;
  if (query.isError) {
    return (
      <div className="mt-6 max-w-xl">
        <Notice kind="error">{messageOf(query.error)}</Notice>
      </div>
    );
  }
  const { milk, batches, orders, possibleOrders, recalls } = query.data;
  return (
    <div className="mt-8 space-y-8">
      <RecallLinks recalls={recalls} />
      <div className="grid gap-8 lg:grid-cols-2">
        <Section title="Milk">
          {milk.length === 0 && <p className="text-muted-foreground">No milk is linked.</p>}
          <ul className="divide-y divide-border">
            {milk.map((row) => (
              <li key={row.id} className="py-2">
                <Link
                  to={`/collections/${row.id}`}
                  className="font-semibold text-primary underline"
                >
                  {row.number}
                </Link>
                , {row.farmerName}
                <p className="text-sm text-muted-foreground">
                  {formatDate(row.date)}. {collectionStatusLabels[row.status]}
                </p>
              </li>
            ))}
          </ul>
        </Section>
        <Section title="Batches">
          {batches.length === 0 && <p className="text-muted-foreground">No batch is linked.</p>}
          <ul className="divide-y divide-border">
            {batches.map(({ id, number, product, date, packs }) => (
              <li key={id} className="py-2">
                <Link to={`/batches/${id}`} className="font-semibold text-primary underline">
                  {number}
                </Link>
                , {product.name}, {formatDate(date)}
                {packs.map((pack) => (
                  <p key={pack.id} className="text-sm">
                    {pack.number}: {pack.packs} x {formatQuantity(pack.size, product.unit)}.{' '}
                    {packStatusLabels[pack.status]}
                  </p>
                ))}
              </li>
            ))}
          </ul>
        </Section>
      </div>
      <Section title="Orders">
        <AffectedOrders orders={orders} empty="No order is linked." />
      </Section>
      {possibleOrders.length > 0 && (
        <Section title="Possibly connected orders">
          <p className="mb-2 text-sm text-muted-foreground">
            No batch was recorded for these, and the pack size and dates fit.
          </p>
          <AffectedOrders orders={possibleOrders} empty="" />
        </Section>
      )}
    </div>
  );
}
