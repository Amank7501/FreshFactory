import {
  batchSummarySchema,
  formatDate,
  formatQuantity,
  hasPermission,
  listOf,
  packStatuses,
  packStatusLabels,
} from '@freshfactory/contracts';
import {
  apiGet,
  Button,
  buttonVariants,
  LoadError,
  Loading,
  SelectField,
  TextField,
} from '@freshfactory/ui';
import { useInfiniteQuery } from '@tanstack/react-query';
import { Link, useSearchParams } from 'react-router';
import { useStaff } from '../session.js';

const names = ['status', 'from', 'to'] as const;

export function BatchesPage() {
  const { role } = useStaff();
  const [params, setParams] = useSearchParams();
  const filter = Object.fromEntries(names.map((name) => [name, params.get(name) ?? '']));
  const query = new URLSearchParams(filter).toString();
  const batches = useInfiniteQuery({
    queryKey: ['batches', 'list', query],
    initialPageParam: '',
    queryFn: ({ pageParam, signal }) =>
      apiGet(
        `/admin/batches?${query}${pageParam && `&cursor=${pageParam}`}`,
        listOf(batchSummarySchema),
        signal,
      ),
    getNextPageParam: (page) => page.nextCursor,
  });
  const items = batches.data?.pages.flatMap((page) => page.items) ?? [];
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-2xl font-bold">Batches</h1>
        {hasPermission(role, 'batches.record') && (
          <Link to="/batches/new" className={buttonVariants()}>
            Record a batch
          </Link>
        )}
      </div>
      <form
        key={query}
        role="search"
        className="mt-6 grid items-end gap-3 sm:grid-cols-[1fr_1fr_1fr_auto]"
        onSubmit={(event) => {
          event.preventDefault();
          const data = new FormData(event.currentTarget);
          setParams(
            names.flatMap((name) => {
              const value = String(data.get(name));
              return value ? [[name, value] as [string, string]] : [];
            }),
          );
        }}
      >
        <SelectField label="With packs" name="status" defaultValue={filter.status}>
          <option value="">Any status</option>
          {packStatuses.map((status) => (
            <option key={status} value={status}>
              {packStatusLabels[status]}
            </option>
          ))}
        </SelectField>
        <TextField label="Processed from" name="from" type="date" defaultValue={filter.from} />
        <TextField label="To" name="to" type="date" defaultValue={filter.to} />
        <Button type="submit" variant="outline">
          Find
        </Button>
      </form>
      {batches.isPending && <Loading />}
      {batches.isError && (
        <LoadError error={batches.error} onRetry={() => void batches.refetch()} />
      )}
      {batches.isSuccess && items.length === 0 && (
        <p className="mt-6 text-muted-foreground">No batches here.</p>
      )}
      <ul className="mt-6 divide-y divide-border">
        {items.map(({ id, number, product, processorName, date, packs }) => (
          <li key={id} className="flex flex-wrap justify-between gap-x-6 gap-y-1 py-3">
            <div>
              <Link to={`/batches/${id}`} className="font-semibold text-primary underline">
                {number}
              </Link>{' '}
              <span className="font-medium">{product.name}</span>
              <p className="text-sm text-muted-foreground">
                {formatDate(date)}, {processorName}
              </p>
            </div>
            <ul className="text-sm sm:text-right">
              {packs.length === 0 && <li>No packs recorded yet</li>}
              {packs.map((pack) => (
                <li key={pack.id}>
                  {pack.packs} x {formatQuantity(pack.size, product.unit)}:{' '}
                  <span
                    className={
                      pack.status === 'WAITING' || pack.status === 'RELEASED'
                        ? 'font-medium'
                        : 'font-medium text-destructive'
                    }
                  >
                    {packStatusLabels[pack.status]}
                  </span>
                </li>
              ))}
            </ul>
          </li>
        ))}
      </ul>
      {batches.hasNextPage && (
        <Button
          variant="outline"
          className="mt-4"
          disabled={batches.isFetchingNextPage}
          onClick={() => void batches.fetchNextPage()}
        >
          Show older batches
        </Button>
      )}
    </>
  );
}
