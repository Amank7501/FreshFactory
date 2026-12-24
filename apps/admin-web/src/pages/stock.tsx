import {
  addDays,
  bulkStockSchema,
  businessDate,
  formatDate,
  formatFullDate,
  formatInstant,
  formatQuantity,
  hasPermission,
  movePacksSchema,
  packStatusLabels,
  stockChangeLabels,
  stockChangesSchema,
  stockSettingsSchema,
  storagePlaceInputSchema,
  type PackStock,
  type ProductUnit,
  type StockChange,
  type StoragePlace,
} from '@freshfactory/contracts';
import {
  apiGet,
  apiSend,
  Button,
  CheckboxField,
  Dialog,
  LoadError,
  Loading,
  Notice,
  SelectField,
  TextField,
  useForm,
} from '@freshfactory/ui';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { Cell, DataTable } from '../data-table.js';
import { DialogButtons } from '../dialog-buttons.js';
import { litres, useRefreshMilk } from '../milk.js';
import { toNumber } from '../numbers.js';
import { Section } from '../section.js';
import { useStaff } from '../session.js';
import { packCount, StockButtons, StockHeading, usePackStock } from '../stock.js';

type Pack = PackStock['packs'][number];

/** One row for each pack size, added up over its batches. */
function totalsOf(packs: Pack[]) {
  const totals = new Map<
    string,
    Pick<Pack, 'name' | 'size' | 'unit' | 'inStock' | 'promised' | 'free'> & {
      notReleased: number;
      expired: number;
    }
  >();
  for (const pack of packs) {
    const { packId, name, size, unit, inStock, promised, free, isExpired, status } = pack;
    const row = totals.get(packId) ?? {
      name,
      size,
      unit,
      inStock: 0,
      promised: 0,
      free: 0,
      notReleased: 0,
      expired: 0,
    };
    row.inStock += inStock;
    row.promised += promised;
    row.free += free;
    if (status !== 'RELEASED') row.notReleased += inStock - promised;
    else if (isExpired) row.expired += inStock - promised;
    totals.set(packId, row);
  }
  return [...totals].sort(([, a], [, b]) => a.name.localeCompare(b.name) || a.size - b.size);
}

export function StockPage() {
  const { role } = useStaff();
  const query = usePackStock();
  const [moving, setMoving] = useState<Pack | null>(null);
  const canRecord = hasPermission(role, 'batches.record');
  if (query.isPending) return <Loading />;
  if (query.isError) return <LoadError error={query.error} onRetry={() => void query.refetch()} />;
  const { packs, places, settings, today } = query.data;
  const soon = addDays(today, settings.expiryWarningDays);
  return (
    <>
      <StockHeading current="/stock" />
      <div className="mt-8 space-y-10">
        <Section title="By pack size">
          {packs.length === 0 ? (
            <p className="text-muted-foreground">
              No packs in stock. Packs are added on the page of their batch.
            </p>
          ) : (
            <DataTable
              columns={['Product', '>In stock', '>In orders', '>Not released', '>Expired', '>Free']}
            >
              {totalsOf(packs).map(([packId, row]) => (
                <tr key={packId}>
                  <Cell>
                    {row.name}, {formatQuantity(row.size, row.unit)}
                  </Cell>
                  <Cell isNumber>{row.inStock}</Cell>
                  <Cell isNumber>{row.promised}</Cell>
                  <Cell isNumber>{row.notReleased}</Cell>
                  <Cell isNumber>{row.expired}</Cell>
                  <Cell isNumber>
                    <strong>{row.free}</strong>
                  </Cell>
                </tr>
              ))}
            </DataTable>
          )}
          <p className="mt-2 text-sm text-muted-foreground">
            Only free packs can go into new orders. Recalled packs are counted in their recall.
          </p>
        </Section>
        {packs.length > 0 && (
          <Section title="By batch, first to expire on top">
            <DataTable
              columns={['Packs', 'Use by', 'Place', '>In stock', '>In orders', '>Free', '']}
            >
              {packs.map((pack) => (
                <tr key={pack.id}>
                  <Cell>
                    <Link
                      to={`/batches/${pack.batchId}`}
                      className="font-semibold text-primary underline"
                    >
                      {pack.number}
                    </Link>
                    <span className="block">
                      {pack.name}, {formatQuantity(pack.size, pack.unit)}
                      {pack.code !== pack.number && `, code ${pack.code}`}
                    </span>
                    {pack.status !== 'RELEASED' && (
                      <span
                        className={pack.status === 'WAITING' ? 'block' : 'block text-destructive'}
                      >
                        {packStatusLabels[pack.status]}
                      </span>
                    )}
                  </Cell>
                  <Cell>
                    <UseBy pack={pack} soon={soon} />
                  </Cell>
                  <Cell>
                    {pack.placeName ?? 'Not set'}
                    {canRecord && places.length > 0 && (
                      <Button
                        variant="ghost"
                        className="block px-0"
                        aria-label={`Move ${pack.number}`}
                        onClick={() => setMoving(pack)}
                      >
                        Move
                      </Button>
                    )}
                  </Cell>
                  <Cell isNumber>{pack.inStock}</Cell>
                  <Cell isNumber>{pack.promised}</Cell>
                  <Cell isNumber>{pack.free}</Cell>
                  <Cell>
                    <StockButtons
                      source="PACKS"
                      id={pack.id}
                      number={pack.number}
                      unit={null}
                      left={pack.inStock - pack.promised}
                      removed={pack.removed}
                    />
                  </Cell>
                </tr>
              ))}
            </DataTable>
          </Section>
        )}
        {hasPermission(role, 'stock.manage') && (
          <div className="grid gap-10 lg:grid-cols-2">
            <Places places={places} />
            <Settings settings={settings} />
          </div>
        )}
      </div>
      {moving && <MoveDialog pack={moving} places={places} onClose={() => setMoving(null)} />}
    </>
  );
}

function UseBy({ pack: { useBy, isExpired }, soon }: { pack: Pack; soon: string }) {
  if (!useBy) return 'Not known';
  if (isExpired) {
    return <strong className="text-destructive">Expired {formatFullDate(useBy)}</strong>;
  }
  return (
    <>
      {formatFullDate(useBy)}
      {useBy <= soon && <strong className="block text-destructive">Expires soon</strong>}
    </>
  );
}

function MoveDialog({
  pack,
  places,
  onClose,
}: {
  pack: Pack;
  places: StoragePlace[];
  onClose: () => void;
}) {
  const refresh = useRefreshMilk();
  const form = useForm(
    movePacksSchema,
    async (values) => {
      await apiSend('PUT', `/admin/stock/packs/${pack.id}/place`, values);
      await refresh();
      onClose();
    },
    (values) => ({ placeId: values.placeId || null }),
  );
  return (
    <Dialog title={`Move ${pack.number}`} onClose={onClose}>
      <form {...form.formProps} className="space-y-5">
        <PlaceField places={places} current={pack.placeId} />
        {form.formError && <Notice kind="error">{form.formError}</Notice>}
        <DialogButtons onClose={onClose}>
          <Button type="submit" disabled={form.isSubmitting}>
            Save place
          </Button>
        </DialogButtons>
      </form>
    </Dialog>
  );
}

export function PlaceField({
  places,
  current = null,
}: {
  places: StoragePlace[];
  current?: string | null;
}) {
  return (
    <SelectField label="Storage place" name="placeId" defaultValue={current ?? ''}>
      <option value="">Not set</option>
      {places
        .filter((place) => place.active || place.id === current)
        .map(({ id, name }) => (
          <option key={id} value={id}>
            {name}
          </option>
        ))}
    </SelectField>
  );
}

function Places({ places }: { places: StoragePlace[] }) {
  const [open, setOpen] = useState<StoragePlace | 'new' | null>(null);
  return (
    <Section title="Storage places">
      {places.length === 0 && (
        <p className="text-muted-foreground">Such as Cold room or Freezer 1. None yet.</p>
      )}
      <ul className="divide-y divide-border">
        {places.map((place) => (
          <li key={place.id} className="flex items-center justify-between gap-4 py-1">
            <span>
              {place.name}
              {!place.active && ' (not in use)'}
            </span>
            <Button
              variant="ghost"
              className="px-0"
              aria-label={`Change ${place.name}`}
              onClick={() => setOpen(place)}
            >
              Change
            </Button>
          </li>
        ))}
      </ul>
      <Button variant="outline" className="mt-3" onClick={() => setOpen('new')}>
        Add place
      </Button>
      {open && <PlaceDialog place={open === 'new' ? null : open} onClose={() => setOpen(null)} />}
    </Section>
  );
}

function PlaceDialog({ place, onClose }: { place: StoragePlace | null; onClose: () => void }) {
  const refresh = useRefreshMilk();
  const form = useForm(
    storagePlaceInputSchema,
    async (values) => {
      if (place) await apiSend('PUT', `/admin/storage-places/${place.id}`, values);
      else await apiSend('POST', '/admin/storage-places', values);
      await refresh();
      onClose();
    },
    (values) => ({ ...values, active: place ? values.active === 'on' : true }),
  );
  return (
    <Dialog title={place ? `Change ${place.name}` : 'Add storage place'} onClose={onClose}>
      <form {...form.formProps} className="space-y-5">
        <TextField label="Name" name="name" defaultValue={place?.name} error={form.errors.name} />
        {place && <CheckboxField label="In use" name="active" defaultChecked={place.active} />}
        {form.formError && <Notice kind="error">{form.formError}</Notice>}
        <DialogButtons onClose={onClose}>
          <Button type="submit" disabled={form.isSubmitting}>
            Save place
          </Button>
        </DialogButtons>
      </form>
    </Dialog>
  );
}

function Settings({ settings }: { settings: PackStock['settings'] }) {
  const refresh = useRefreshMilk();
  const [isSaved, setIsSaved] = useState(false);
  const form = useForm(
    stockSettingsSchema,
    async (values) => {
      setIsSaved(false);
      await apiSend('PUT', '/admin/stock/settings', values);
      await refresh();
      setIsSaved(true);
    },
    (values) => ({
      expiryWarningDays: toNumber(values.expiryWarningDays),
      planDays: toNumber(values.planDays),
    }),
  );
  return (
    <Section title="Stock settings">
      <form {...form.formProps} className="space-y-4">
        <TextField
          label="Warn this many days before packs expire"
          name="expiryWarningDays"
          type="number"
          min={0}
          defaultValue={settings.expiryWarningDays}
          error={form.errors.expiryWarningDays}
        />
        <TextField
          label="Days to plan ahead"
          name="planDays"
          type="number"
          min={1}
          defaultValue={settings.planDays}
          error={form.errors.planDays}
        />
        {form.formError && <Notice kind="error">{form.formError}</Notice>}
        {isSaved && <Notice>Saved.</Notice>}
        <Button type="submit" variant="outline" disabled={form.isSubmitting}>
          Save settings
        </Button>
      </form>
    </Section>
  );
}

export function BulkStockPage() {
  const query = useQuery({
    queryKey: ['batches', 'stock', 'bulk'],
    queryFn: ({ signal }) => apiGet('/admin/stock/bulk', bulkStockSchema, signal),
  });
  if (query.isPending) return <Loading />;
  if (query.isError) return <LoadError error={query.error} onRetry={() => void query.refetch()} />;
  const { milk, batches } = query.data;
  const total = milk.reduce((sum, row) => sum + row.left, 0);
  return (
    <>
      <StockHeading current="/stock/bulk" />
      <div className="mt-8 space-y-10">
        <Section title="Accepted milk that is left">
          {milk.length === 0 ? (
            <p className="text-muted-foreground">No accepted milk is left.</p>
          ) : (
            <DataTable
              columns={['Milk', 'Collected', '>Left', '']}
              foot={
                <tr>
                  <Cell>Total</Cell>
                  <Cell>{null}</Cell>
                  <Cell isNumber>{litres(total)}</Cell>
                  <Cell>{null}</Cell>
                </tr>
              }
            >
              {milk.map((row) => (
                <tr key={row.id}>
                  <Cell>
                    <Link
                      to={`/collections/${row.id}`}
                      className="font-semibold text-primary underline"
                    >
                      {row.number}
                    </Link>
                    , {row.farmerName}
                  </Cell>
                  <Cell>{formatDate(row.date)}</Cell>
                  <Cell isNumber>{litres(row.left)}</Cell>
                  <Cell>
                    <StockButtons source="MILK" unit="ML" {...row} />
                  </Cell>
                </tr>
              ))}
            </DataTable>
          )}
        </Section>
        <Section title="Processed but not packed">
          {batches.length === 0 ? (
            <p className="text-muted-foreground">Everything that was produced is packed.</p>
          ) : (
            <DataTable columns={['Batch', 'Processed', '>Left', '']}>
              {batches.map((row) => (
                <tr key={row.id}>
                  <Cell>
                    <Link
                      to={`/batches/${row.id}`}
                      className="font-semibold text-primary underline"
                    >
                      {row.number}
                    </Link>
                    , {row.name}
                  </Cell>
                  <Cell>{formatDate(row.date)}</Cell>
                  <Cell isNumber>{formatQuantity(row.left, row.unit)}</Cell>
                  <Cell>
                    <StockButtons source="BATCH" {...row} />
                  </Cell>
                </tr>
              ))}
            </DataTable>
          )}
        </Section>
      </div>
    </>
  );
}

const signed = (quantity: number, unit: ProductUnit) =>
  `${quantity < 0 ? '-' : ''}${formatQuantity(Math.abs(quantity), unit)}`;

const amountOf = ({ packs, quantity, unit }: StockChange) =>
  packs === null ? formatQuantity(Math.abs(quantity), unit) : packCount(Math.abs(packs));

function sumByName(items: StockChange[]) {
  const totals = new Map<string, { name: string; unit: ProductUnit; quantity: number }>();
  for (const { source, name, unit, quantity } of items) {
    const row = totals.get(`${source} ${name}`) ?? { name, unit, quantity: 0 };
    row.quantity += quantity;
    totals.set(`${source} ${name}`, row);
  }
  return [...totals].sort(([, a], [, b]) => a.name.localeCompare(b.name));
}

export function StockChangesPage() {
  const today = businessDate(new Date());
  const [params, setParams] = useSearchParams();
  const from = params.get('from') ?? addDays(today, -6);
  const to = params.get('to') ?? today;
  const query = useQuery({
    queryKey: ['batches', 'stock', 'changes', from, to],
    queryFn: ({ signal }) =>
      apiGet(
        `/admin/stock/changes?${new URLSearchParams({ from, to })}`,
        stockChangesSchema,
        signal,
      ),
  });
  const items = query.data?.items ?? [];
  return (
    <>
      <StockHeading current="/stock/changes" />
      <form
        key={`${from} ${to}`}
        className="mt-6 flex flex-wrap items-end gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          const data = new FormData(event.currentTarget);
          setParams({ from: String(data.get('from')), to: String(data.get('to')) });
        }}
      >
        <TextField label="From" name="from" type="date" required defaultValue={from} />
        <TextField label="To" name="to" type="date" required defaultValue={to} />
        <Button type="submit" variant="outline">
          Show
        </Button>
      </form>
      {query.isPending && <Loading />}
      {query.isError && <LoadError error={query.error} onRetry={() => void query.refetch()} />}
      {query.isSuccess && items.length === 0 && (
        <p className="mt-6 text-muted-foreground">Nothing was written off in these days.</p>
      )}
      {items.length > 0 && (
        <div className="mt-8 space-y-10">
          <Section title="Total">
            <p className="text-sm text-muted-foreground">Less what was put back.</p>
            <DataTable columns={['Item', '>Written off']}>
              {sumByName(items).map(([key, { name, unit, quantity }]) => (
                <tr key={key}>
                  <Cell>{name}</Cell>
                  <Cell isNumber>{signed(quantity, unit)}</Cell>
                </tr>
              ))}
            </DataTable>
          </Section>
          <Section title="Every change">
            <ul className="divide-y divide-border border-y border-border">
              {items.map((item) => (
                <li key={item.id} className="py-3">
                  <p>
                    <span className="font-medium">{stockChangeLabels[item.kind]}</span>:{' '}
                    {amountOf(item)} of {item.name}, <ItemLink item={item} />
                  </p>
                  <p className="text-sm">{item.reason}</p>
                  <p className="text-sm text-muted-foreground">
                    {formatInstant(item.at)} by {item.by}
                  </p>
                  {item.kind !== 'PUT_BACK' && (
                    <StockButtons
                      source={item.source}
                      id={item.sourceId}
                      number={item.number}
                      unit={item.packs === null ? item.unit : null}
                      left={0}
                      removed={item.removed}
                    />
                  )}
                </li>
              ))}
            </ul>
          </Section>
        </div>
      )}
    </>
  );
}

function ItemLink({ item: { source, pageId, number } }: { item: StockChange }) {
  if (!pageId) return number;
  const page = source === 'MILK' ? 'collections' : 'batches';
  return (
    <Link to={`/${page}/${pageId}`} className="font-semibold text-primary underline">
      {number}
    </Link>
  );
}
