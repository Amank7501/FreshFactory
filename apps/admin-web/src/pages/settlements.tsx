import {
  addDays,
  businessDate,
  createSettlementSchema,
  formatFullDate,
  formatPaise,
  listOf,
  settlementSchema,
  settlementStatuses,
  settlementStatusLabels,
  settlementSummarySchema,
} from '@freshfactory/contracts';
import {
  apiGet,
  apiSend,
  Button,
  Dialog,
  LoadError,
  Loading,
  Notice,
  SelectField,
  TextField,
  useForm,
} from '@freshfactory/ui';
import { useInfiniteQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { Cell, DataTable } from '../data-table.js';
import { DialogButtons } from '../dialog-buttons.js';
import { useFarmerChoices, useMilkSettings, useRefreshMilk } from '../milk.js';

export function SettlementsPage() {
  const [params, setParams] = useSearchParams();
  const [isCreating, setIsCreating] = useState(false);
  const status = params.get('status') ?? '';
  const farmerId = params.get('farmerId') ?? '';
  const query = new URLSearchParams({ status, farmerId }).toString();
  const farmers = useFarmerChoices();
  const settlements = useInfiniteQuery({
    queryKey: ['settlements', 'list', query],
    initialPageParam: '',
    queryFn: ({ pageParam, signal }) =>
      apiGet(
        `/admin/settlements?${query}${pageParam && `&cursor=${pageParam}`}`,
        listOf(settlementSummarySchema),
        signal,
      ),
    getNextPageParam: (page) => page.nextCursor,
  });
  const items = settlements.data?.pages.flatMap((page) => page.items) ?? [];
  return (
    <>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold">Settlements</h1>
          <p className="mt-1 text-muted-foreground">What each farmer is paid for accepted milk.</p>
        </div>
        <Button onClick={() => setIsCreating(true)}>Prepare settlement</Button>
      </div>
      <form
        key={`${query}|${farmers.isSuccess}`}
        role="search"
        className="mt-6 grid max-w-2xl items-end gap-3 sm:grid-cols-[1fr_1fr_auto]"
        onSubmit={(event) => {
          event.preventDefault();
          const data = new FormData(event.currentTarget);
          setParams(
            ['status', 'farmerId'].flatMap((name) => {
              const value = String(data.get(name));
              return value ? [[name, value] as [string, string]] : [];
            }),
          );
        }}
      >
        <SelectField label="Status" name="status" defaultValue={status}>
          <option value="">Any status</option>
          {settlementStatuses.map((value) => (
            <option key={value} value={value}>
              {settlementStatusLabels[value]}
            </option>
          ))}
        </SelectField>
        <SelectField label="Farmer" name="farmerId" defaultValue={farmerId}>
          <option value="">Any farmer</option>
          {farmers.data?.map(({ id, name }) => (
            <option key={id} value={id}>
              {name}
            </option>
          ))}
        </SelectField>
        <Button type="submit" variant="outline">
          Find
        </Button>
      </form>
      {settlements.isPending && <Loading />}
      {settlements.isError && (
        <LoadError error={settlements.error} onRetry={() => void settlements.refetch()} />
      )}
      {settlements.isSuccess && items.length === 0 && (
        <p className="mt-6 text-muted-foreground">No settlements here.</p>
      )}
      {items.length > 0 && (
        <div className="mt-6">
          <DataTable columns={['Settlement', 'Farmer', 'Period', 'Status', '>Total']}>
            {items.map((item) => (
              <tr key={item.id}>
                <Cell>
                  <Link
                    to={`/settlements/${item.id}`}
                    className="font-semibold text-primary underline"
                  >
                    {item.number}
                  </Link>
                </Cell>
                <Cell>{item.farmer.name}</Cell>
                <Cell>
                  {formatFullDate(item.from)} to {formatFullDate(item.to)}
                </Cell>
                <Cell>{settlementStatusLabels[item.status]}</Cell>
                <Cell isNumber>
                  {item.totalPaise === null ? 'Not final' : formatPaise(item.totalPaise)}
                </Cell>
              </tr>
            ))}
          </DataTable>
        </div>
      )}
      {settlements.hasNextPage && (
        <Button
          variant="outline"
          className="mt-4"
          disabled={settlements.isFetchingNextPage}
          onClick={() => void settlements.fetchNextPage()}
        >
          Show older settlements
        </Button>
      )}
      {isCreating && <CreateDialog farmerId={farmerId} onClose={() => setIsCreating(false)} />}
    </>
  );
}

function CreateDialog({ farmerId, onClose }: { farmerId: string; onClose: () => void }) {
  const navigate = useNavigate();
  const refresh = useRefreshMilk();
  const farmers = useFarmerChoices();
  const settings = useMilkSettings();
  const today = businessDate(new Date());
  const form = useForm(createSettlementSchema, async (values) => {
    const { id } = settlementSchema.parse(await apiSend('POST', '/admin/settlements', values));
    await refresh();
    await navigate(`/settlements/${id}`);
  });
  return (
    <Dialog title="Prepare settlement" onClose={onClose}>
      {farmers.data && settings.data ? (
        <form {...form.formProps} className="space-y-5">
          {form.formError && <Notice kind="error">{form.formError}</Notice>}
          <SelectField
            label="Farmer"
            name="farmerId"
            defaultValue={farmerId}
            error={form.errors.farmerId}
          >
            <option value="">Choose</option>
            {farmers.data.map(({ id, name, active }) => (
              <option key={id} value={id}>
                {active ? name : `${name} (inactive)`}
              </option>
            ))}
          </SelectField>
          <div className="grid grid-cols-2 gap-4">
            <TextField
              label="From"
              name="from"
              type="date"
              defaultValue={addDays(today, 1 - settings.data.periodDays)}
              error={form.errors.from}
            />
            <TextField
              label="To"
              name="to"
              type="date"
              defaultValue={today}
              error={form.errors.to}
            />
          </div>
          <p className="text-sm text-muted-foreground">
            Accepted milk from earlier dates that was never settled is included too.
          </p>
          <DialogButtons onClose={onClose}>
            <Button type="submit" disabled={form.isSubmitting}>
              Prepare
            </Button>
          </DialogButtons>
        </form>
      ) : farmers.isError || settings.isError ? (
        <LoadError
          error={farmers.error ?? settings.error}
          onRetry={() => void Promise.all([farmers.refetch(), settings.refetch()])}
        />
      ) : (
        <Loading />
      )}
    </Dialog>
  );
}
