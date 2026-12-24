import {
  addDays,
  businessDate,
  collectionSettingsSchema,
  collectionStatuses,
  collectionStatusLabels,
  collectionSummarySchema,
  formatDate,
  formatPercent,
  formatTemperature,
  hasPermission,
  listOf,
  milkRangeSchema,
  milkSessionLabels,
  milkSummarySchema,
  type CollectionSettings,
} from '@freshfactory/contracts';
import {
  apiGet,
  apiSend,
  Button,
  buttonVariants,
  LoadError,
  Loading,
  Notice,
  SelectField,
  TextField,
  useForm,
} from '@freshfactory/ui';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { Cell, DataTable } from '../data-table.js';
import {
  litres,
  reading,
  useFarmerChoices,
  useMilkOverview,
  useMilkSettings,
  useRefreshMilk,
} from '../milk.js';
import { decimalOrNull, toNumber } from '../numbers.js';
import { useStaff } from '../session.js';
import { TabLinks } from '../tab-links.js';

const tabs = [
  { to: '/collections', label: 'Collections' },
  { to: '/collections/summary', label: 'Litres by farmer' },
];

export function CollectionsPage() {
  const { role } = useStaff();
  const [params, setParams] = useSearchParams();
  const names = ['status', 'farmerId', 'from', 'to'] as const;
  const filter = Object.fromEntries(names.map((name) => [name, params.get(name) ?? '']));
  const query = new URLSearchParams(filter).toString();
  const farmers = useFarmerChoices();
  const collections = useInfiniteQuery({
    queryKey: ['milk', 'list', query],
    initialPageParam: '',
    queryFn: ({ pageParam, signal }) =>
      apiGet(
        `/admin/collections?${query}${pageParam && `&cursor=${pageParam}`}`,
        listOf(collectionSummarySchema),
        signal,
      ),
    getNextPageParam: (page) => page.nextCursor,
  });
  const items = collections.data?.pages.flatMap((page) => page.items) ?? [];
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-2xl font-bold">Milk collection</h1>
        {hasPermission(role, 'milk.record') && (
          <Link to="/collections/new" className={buttonVariants()}>
            Record milk
          </Link>
        )}
      </div>
      <TabLinks label="Milk views" current="/collections" tabs={tabs} />
      <Needed />
      <form
        key={`${query}|${farmers.isSuccess}`}
        role="search"
        className="mt-8 grid items-end gap-3 sm:grid-cols-2 lg:grid-cols-[1fr_1fr_1fr_1fr_auto]"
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
        <SelectField label="Status" name="status" defaultValue={filter.status}>
          <option value="">Any status</option>
          {collectionStatuses.map((status) => (
            <option key={status} value={status}>
              {collectionStatusLabels[status]}
            </option>
          ))}
        </SelectField>
        <SelectField label="Farmer" name="farmerId" defaultValue={filter.farmerId}>
          <option value="">Any farmer</option>
          {farmers.data?.map(({ id, name }) => (
            <option key={id} value={id}>
              {name}
            </option>
          ))}
        </SelectField>
        <TextField label="From" name="from" type="date" defaultValue={filter.from} />
        <TextField label="To" name="to" type="date" defaultValue={filter.to} />
        <Button type="submit" variant="outline">
          Find
        </Button>
      </form>
      {collections.isPending && <Loading />}
      {collections.isError && (
        <LoadError error={collections.error} onRetry={() => void collections.refetch()} />
      )}
      {collections.isSuccess && items.length === 0 && (
        <p className="mt-6 text-muted-foreground">No milk collections here.</p>
      )}
      <ul className="mt-6 divide-y divide-border">
        {items.map((item) => (
          <li key={item.id} className="flex flex-wrap justify-between gap-x-6 gap-y-1 py-3">
            <div>
              <Link to={`/collections/${item.id}`} className="font-semibold text-primary underline">
                {item.number}
              </Link>{' '}
              <span className="font-medium">{item.farmer.name}</span>
              <p className="text-sm text-muted-foreground">
                {formatDate(item.date)}, {milkSessionLabels[item.session].toLowerCase()}.{' '}
                {reading(item.temperature, formatTemperature)}, fat{' '}
                {reading(item.fat, formatPercent).toLowerCase()}, SNF{' '}
                {reading(item.snf, formatPercent).toLowerCase()}
              </p>
            </div>
            <div className="sm:text-right">
              <p className="font-semibold tabular-nums">{litres(item.quantityMl)}</p>
              <p className="text-sm">{collectionStatusLabels[item.status]}</p>
            </div>
          </li>
        ))}
      </ul>
      {collections.hasNextPage && (
        <Button
          variant="outline"
          className="mt-4"
          disabled={collections.isFetchingNextPage}
          onClick={() => void collections.fetchNextPage()}
        >
          Show older collections
        </Button>
      )}
      {hasPermission(role, 'settlements.approve') && <Settings />}
    </>
  );
}

function Needed() {
  const { data } = useMilkOverview();
  if (!data) return null;
  return (
    <section className="mt-6 grid gap-4 sm:grid-cols-2" aria-label="Milk needed">
      {data.days.map(({ date, neededMl, isIncomplete, acceptedMl, waitingMl }) => {
        const shortMl = Math.max(0, (neededMl ?? 0) - acceptedMl);
        return (
          <div key={date} className="rounded-lg border border-border p-4">
            <h2 className="font-semibold">For delivery on {formatDate(date)}</h2>
            <p>Needed: {neededMl === null ? 'no supply plan confirmed yet' : litres(neededMl)}</p>
            <p>Accepted: {litres(acceptedMl)}</p>
            {waitingMl > 0 && <p>Waiting or on hold: {litres(waitingMl)}</p>}
            {isIncomplete && (
              <p className="font-semibold text-destructive">
                More is needed: a planned product has no milk figure.
              </p>
            )}
            {neededMl !== null && (shortMl > 0 || !isIncomplete) && (
              <p className={shortMl > 0 ? 'font-semibold text-destructive' : 'font-semibold'}>
                {shortMl > 0 ? `Still short: ${litres(shortMl)}` : 'Enough milk is accepted.'}
              </p>
            )}
          </div>
        );
      })}
    </section>
  );
}

export function MilkSummaryPage() {
  const today = businessDate(new Date());
  const [range, setRange] = useState({ from: addDays(today, -9), to: today });
  const form = useForm(milkRangeSchema, async (values) => setRange(values));
  const summary = useQuery({
    queryKey: ['milk', 'summary', range],
    queryFn: ({ signal }) =>
      apiGet(`/admin/collections/summary?${new URLSearchParams(range)}`, milkSummarySchema, signal),
  });
  const columns = ['accepted', 'rejected', 'held', 'waiting'] as const;
  return (
    <>
      <h1 className="text-2xl font-bold">Milk collection</h1>
      <TabLinks label="Milk views" current="/collections/summary" tabs={tabs} />
      <form {...form.formProps} className="mt-6 flex flex-wrap items-end gap-3">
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
      {summary.isPending && <Loading />}
      {summary.isError && (
        <LoadError error={summary.error} onRetry={() => void summary.refetch()} />
      )}
      {summary.data?.rows.length === 0 && (
        <p className="mt-6 text-muted-foreground">No milk was collected in this period.</p>
      )}
      {summary.data && summary.data.rows.length > 0 && (
        <div className="mt-6 max-w-4xl">
          <DataTable
            columns={['Date', 'Farmer', '>Accepted', '>Rejected', '>On hold', '>Waiting']}
            foot={
              <tr>
                <Cell>Total</Cell>
                <Cell>{null}</Cell>
                {columns.map((column) => (
                  <Cell key={column} isNumber>
                    {litres(summary.data.total[column])}
                  </Cell>
                ))}
              </tr>
            }
          >
            {summary.data.rows.map(({ date, farmer, ...row }) => (
              <tr key={`${date} ${farmer.id}`}>
                <Cell>{formatDate(date)}</Cell>
                <Cell>
                  <Link
                    to={`/collections?${new URLSearchParams({ farmerId: farmer.id, from: date, to: date })}`}
                    className="font-semibold text-primary underline"
                  >
                    {farmer.name}
                  </Link>
                </Cell>
                {columns.map((column) => (
                  <Cell key={column} isNumber>
                    {row[column] === 0 ? '0' : litres(row[column])}
                  </Cell>
                ))}
              </tr>
            ))}
          </DataTable>
        </div>
      )}
    </>
  );
}

// ---- Settings ----

function Settings() {
  const settings = useMilkSettings();
  return (
    <section className="mt-12 max-w-md" aria-labelledby="settings-heading">
      <h2 id="settings-heading" className="text-lg font-semibold">
        Milk settings
      </h2>
      <p className="text-muted-foreground">
        Ask your processor or a food-safety professional for these limits. Milk cannot be accepted
        until all five are set.
      </p>
      {settings.isError && (
        <LoadError error={settings.error} onRetry={() => void settings.refetch()} />
      )}
      {settings.data && <SettingsForm settings={settings.data} />}
    </section>
  );
}

const limits = [
  { name: 'maxTemperature', label: 'Highest temperature in °C', places: 1 },
  { name: 'minFat', label: 'Lowest fat in %', places: 2 },
  { name: 'maxFat', label: 'Highest fat in %', places: 2 },
  { name: 'minSnf', label: 'Lowest SNF in %', places: 2 },
  { name: 'maxSnf', label: 'Highest SNF in %', places: 2 },
] as const;
const counts = [
  { name: 'periodDays', label: 'Days a new settlement suggests' },
  { name: 'documentWarningDays', label: 'Days to warn before a document expires' },
] as const;

function SettingsForm({ settings }: { settings: CollectionSettings }) {
  const refresh = useRefreshMilk();
  const [saved, setSaved] = useState(false);
  const form = useForm(
    collectionSettingsSchema,
    async (values) => {
      setSaved(false);
      await apiSend('PUT', '/admin/collection-settings', values);
      await refresh();
      setSaved(true);
    },
    (values) =>
      Object.fromEntries([
        ...limits.map(({ name, places }) => [name, decimalOrNull(values[name], places)]),
        ...counts.map(({ name }) => [name, toNumber(values[name])]),
      ]),
  );
  return (
    <form {...form.formProps} className="mt-4 space-y-5">
      {form.formError && <Notice kind="error">{form.formError}</Notice>}
      {saved && <Notice>Settings saved.</Notice>}
      {limits.map(({ name, label, places }) => (
        <TextField
          key={name}
          label={label}
          name={name}
          inputMode="decimal"
          defaultValue={settings[name] === null ? '' : settings[name] / 10 ** places}
          error={form.errors[name]}
        />
      ))}
      {counts.map(({ name, label }) => (
        <TextField
          key={name}
          label={label}
          name={name}
          type="number"
          min={1}
          defaultValue={settings[name]}
          error={form.errors[name]}
        />
      ))}
      <Button type="submit" variant="outline" disabled={form.isSubmitting}>
        Save settings
      </Button>
    </form>
  );
}
