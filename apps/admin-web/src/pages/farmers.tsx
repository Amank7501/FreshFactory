import { farmerSummarySchema, hasPermission, listOf } from '@freshfactory/contracts';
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
import { Link, useLocation, useSearchParams } from 'react-router';
import { Cell, DataTable } from '../data-table.js';
import { useStaff } from '../session.js';

export function FarmersPage() {
  const { role } = useStaff();
  const [params, setParams] = useSearchParams();
  // Kept out of the address bar, because it is a name or phone number.
  const search = (useLocation().state as { search?: string } | null)?.search ?? '';
  const active = params.get('active') === 'false' ? 'false' : 'true';
  const farmers = useInfiniteQuery({
    queryKey: ['farmers', 'list', active, search],
    initialPageParam: '',
    queryFn: ({ pageParam, signal }) => {
      const query = new URLSearchParams({
        active,
        search,
        ...(pageParam && { cursor: pageParam }),
      });
      return apiGet(`/admin/farmers?${query}`, listOf(farmerSummarySchema), signal);
    },
    getNextPageParam: (page) => page.nextCursor,
  });
  const items = farmers.data?.pages.flatMap((page) => page.items) ?? [];
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-2xl font-bold">Farmers</h1>
        {hasPermission(role, 'farmers.manage') && (
          <Link to="/farmers/new" className={buttonVariants()}>
            Add farmer
          </Link>
        )}
      </div>
      <form
        key={`${active}|${search}`}
        role="search"
        className="mt-6 grid max-w-2xl items-end gap-3 sm:grid-cols-[1.5fr_1fr_auto]"
        onSubmit={(event) => {
          event.preventDefault();
          const data = new FormData(event.currentTarget);
          setParams(data.get('active') === 'false' ? { active: 'false' } : {}, {
            state: { search: String(data.get('search')).trim() },
          });
        }}
      >
        <TextField label="Name, farm or phone" name="search" defaultValue={search} />
        <SelectField label="Status" name="active" defaultValue={active}>
          <option value="true">Active</option>
          <option value="false">Inactive</option>
        </SelectField>
        <Button type="submit" variant="outline">
          Find
        </Button>
      </form>
      {farmers.isPending && <Loading />}
      {farmers.isError && (
        <LoadError error={farmers.error} onRetry={() => void farmers.refetch()} />
      )}
      {farmers.isSuccess && items.length === 0 && (
        <p className="mt-6 text-muted-foreground">
          {search ? 'No farmer matches this search.' : 'No farmers here yet.'}
        </p>
      )}
      {items.length > 0 && (
        <div className="mt-6">
          <DataTable columns={['Farmer', 'Farm', 'Location', 'Phone']}>
            {items.map((farmer) => (
              <tr key={farmer.id}>
                <Cell>
                  <Link
                    to={`/farmers/${farmer.id}`}
                    className="font-semibold text-primary underline"
                  >
                    {farmer.name}
                  </Link>
                </Cell>
                <Cell>{farmer.farmName}</Cell>
                <Cell>{farmer.location}</Cell>
                <Cell>{farmer.phone}</Cell>
              </tr>
            ))}
          </DataTable>
        </div>
      )}
      {farmers.hasNextPage && (
        <Button
          variant="outline"
          className="mt-4"
          disabled={farmers.isFetchingNextPage}
          onClick={() => void farmers.fetchNextPage()}
        >
          Show more
        </Button>
      )}
    </>
  );
}
