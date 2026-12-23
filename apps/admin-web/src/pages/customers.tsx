import { adminCustomerSummarySchema, listOf } from '@freshfactory/contracts';
import { apiGet, Button, LoadError, Loading, TextField } from '@freshfactory/ui';
import { useInfiniteQuery } from '@tanstack/react-query';
import { Link, useLocation, useNavigate } from 'react-router';

export function CustomersPage() {
  // Kept out of the address bar, because it is often an email or phone number.
  const search = (useLocation().state as { search?: string } | null)?.search ?? '';
  const navigate = useNavigate();
  const customers = useInfiniteQuery({
    queryKey: ['customers', 'list', search],
    initialPageParam: '',
    queryFn: ({ pageParam, signal }) => {
      const query = new URLSearchParams({ search, ...(pageParam && { cursor: pageParam }) });
      return apiGet(`/admin/customers?${query}`, listOf(adminCustomerSummarySchema), signal);
    },
    getNextPageParam: (page) => page.nextCursor,
  });
  const items = customers.data?.pages.flatMap((page) => page.items) ?? [];
  return (
    <>
      <h1 className="text-2xl font-bold">Customers</h1>
      <form
        role="search"
        className="mt-6 flex max-w-md items-end gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          const text = String(new FormData(event.currentTarget).get('search') ?? '').trim();
          void navigate('.', { state: { search: text } });
        }}
      >
        <div className="grow">
          <TextField
            key={search}
            label="Name, email or phone"
            name="search"
            defaultValue={search}
          />
        </div>
        <Button type="submit" variant="outline">
          Find
        </Button>
      </form>
      {customers.isPending && <Loading />}
      {customers.isError && (
        <LoadError error={customers.error} onRetry={() => void customers.refetch()} />
      )}
      {customers.isSuccess && items.length === 0 && (
        <p className="mt-6 text-muted-foreground">
          {search ? 'Nobody matches this search.' : 'No customers yet.'}
        </p>
      )}
      <ul className="mt-6 divide-y divide-border">
        {items.map((customer) => (
          <li key={customer.id} className="flex flex-wrap justify-between gap-x-6 py-3">
            <div>
              <Link
                to={`/customers/${customer.id}`}
                className="font-semibold text-primary underline"
              >
                {customer.name || 'No name yet'}
              </Link>
              <p className="text-sm text-muted-foreground">
                {[customer.email, customer.phone].filter(Boolean).join(', ')}
              </p>
            </div>
            <span className="text-sm text-muted-foreground">
              {customer.orders === 1 ? '1 order' : `${customer.orders} orders`}
            </span>
          </li>
        ))}
      </ul>
      {customers.hasNextPage && (
        <Button
          variant="outline"
          className="mt-4"
          disabled={customers.isFetchingNextPage}
          onClick={() => void customers.fetchNextPage()}
        >
          Show more
        </Button>
      )}
    </>
  );
}
