import {
  adminOrderSummarySchema,
  adminZoneSchema,
  changeStepResultSchema,
  formatDate,
  formatInstant,
  formatPaise,
  hasPermission,
  listOf,
  nextStep,
  orderSettingsSchema,
  orderStatuses,
  orderStatusLabels,
  orderStatusSchema,
  rupeesToPaise,
  type AdminOrderSummary,
  type ChangeStepResult,
  type OrderSettings,
  type OrderStatus,
  type PreparationStep,
} from '@freshfactory/contracts';
import {
  apiGet,
  apiSend,
  Button,
  Dialog,
  LoadError,
  Loading,
  messageOf,
  Notice,
  SelectField,
  TextField,
  useForm,
} from '@freshfactory/ui';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useLocation, useSearchParams } from 'react-router';
import { DialogButtons } from '../dialog-buttons.js';
import { useStaff } from '../session.js';
import { zonesKey } from './delivery.js';

/** The API accepts this many orders in one change. */
const MAX_TOGETHER = 100;
const settingsKey = ['order-settings'];

export function OrdersPage() {
  const { role } = useStaff();
  const [params, setParams] = useSearchParams();
  // Names, emails and phone numbers stay out of the address bar, and so out of server logs.
  const search = (useLocation().state as { search?: string } | null)?.search ?? '';
  const filter = JSON.stringify([params.toString(), search]);
  const status = orderStatusSchema.safeParse(params.get('status')).data;
  const orders = useInfiniteQuery({
    queryKey: ['orders', 'list', filter],
    initialPageParam: '',
    queryFn: ({ pageParam, signal }) => {
      const query = new URLSearchParams(params);
      if (search) query.set('search', search);
      if (pageParam) query.set('cursor', pageParam);
      return apiGet(`/admin/orders?${query}`, listOf(adminOrderSummarySchema), signal);
    },
    getNextPageParam: (page) => page.nextCursor,
  });
  const items = orders.data?.pages.flatMap((page) => page.items) ?? [];
  const next = status && hasPermission(role, 'orders.prepare') ? nextStep(status) : null;
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-2xl font-bold">Orders</h1>
        <Link to="/preparation" className="font-semibold text-primary underline">
          Preparation list
        </Link>
      </div>
      <Filters
        key={`filters ${filter}`}
        params={params}
        search={search}
        onChange={(next, text) => setParams(next, { state: { search: text } })}
      />
      {orders.isPending && <Loading />}
      {orders.isError && <LoadError error={orders.error} onRetry={() => void orders.refetch()} />}
      {orders.isSuccess && items.length === 0 && (
        <p className="mt-6 text-muted-foreground">
          {search || params.size > 0 ? 'No order matches this search.' : 'No orders yet.'}
        </p>
      )}
      {items.length > 0 && (
        <OrderTable key={`table ${filter}`} items={items} status={status} next={next} />
      )}
      {orders.hasNextPage && (
        <Button
          variant="outline"
          className="mt-4"
          disabled={orders.isFetchingNextPage}
          onClick={() => void orders.fetchNextPage()}
        >
          Show older orders
        </Button>
      )}
      {hasPermission(role, 'orders.settings') && <Settings />}
    </>
  );
}

function Filters({
  params,
  search,
  onChange,
}: {
  params: URLSearchParams;
  search: string;
  onChange: (next: Record<string, string>, search: string) => void;
}) {
  const zones = useQuery({
    queryKey: zonesKey,
    queryFn: ({ signal }) => apiGet('/admin/zones', listOf(adminZoneSchema), signal),
  });
  const place = params.get('slotId')
    ? `slotId:${params.get('slotId')}`
    : params.get('zoneId')
      ? `zoneId:${params.get('zoneId')}`
      : '';
  return (
    <form
      role="search"
      className="mt-6 grid items-end gap-3 sm:grid-cols-2 lg:grid-cols-[1.4fr_1fr_1.4fr_1fr_auto]"
      onSubmit={(event) => {
        event.preventDefault();
        const data = new FormData(event.currentTarget);
        const text = (name: string) => String(data.get(name) ?? '').trim();
        const [placeKey = '', placeId = ''] = text('place').split(':');
        const next = {
          date: text('date'),
          status: text('status'),
          ...(placeKey && { [placeKey]: placeId }),
        };
        onChange(
          Object.fromEntries(Object.entries(next).filter(([, value]) => value)),
          text('search'),
        );
      }}
    >
      <TextField label="Order number or customer" name="search" defaultValue={search} />
      <TextField
        label="Delivery date"
        name="date"
        type="date"
        defaultValue={params.get('date') ?? ''}
      />
      {/* Rebuilt once the areas arrive, because the chosen one is not in the list before that. */}
      <SelectField key={String(zones.isSuccess)} label="Area" name="place" defaultValue={place}>
        <option value="">All areas</option>
        {zones.data?.items.map((zone) => (
          <optgroup key={zone.id} label={zone.name}>
            <option value={`zoneId:${zone.id}`}>{zone.name}, all times</option>
            {zone.slots.map((slot) => (
              <option key={slot.id} value={`slotId:${slot.id}`}>
                {zone.name}, {slot.name}
              </option>
            ))}
          </optgroup>
        ))}
      </SelectField>
      <SelectField label="Status" name="status" defaultValue={params.get('status') ?? ''}>
        <option value="">Any status</option>
        {orderStatuses.map((value) => (
          <option key={value} value={value}>
            {orderStatusLabels[value]}
          </option>
        ))}
      </SelectField>
      <div className="flex gap-2">
        <Button type="submit" variant="outline">
          Find
        </Button>
        {(search || params.size > 0) && (
          <Button variant="ghost" className="px-2" onClick={() => onChange({}, '')}>
            Clear
          </Button>
        )}
      </div>
    </form>
  );
}

/** Orders can be moved together once the list shows a single status that has a next step. */
function OrderTable({
  items,
  status,
  next,
}: {
  items: AdminOrderSummary[];
  status: OrderStatus | undefined;
  next: PreparationStep | null;
}) {
  const queryClient = useQueryClient();
  const [chosen, setChosen] = useState<string[]>([]);
  const [isConfirming, setIsConfirming] = useState(false);
  const canMove = next !== null && status !== undefined;
  // An order may have left the list since it was ticked.
  const ids = items.filter((o) => chosen.includes(o.id)).map((o) => o.id);
  const shown = items.slice(0, MAX_TOGETHER).map((o) => o.id);
  const move = useMutation({
    mutationFn: async () =>
      changeStepResultSchema.parse(
        await apiSend('POST', '/admin/orders/status', { orderIds: ids, from: status, to: next }),
      ),
    onSuccess: async () => {
      setChosen([]);
      await queryClient.invalidateQueries({ queryKey: ['orders'] });
    },
    onSettled: () => setIsConfirming(false),
  });
  return (
    <div className="mt-6">
      {move.isError && <Notice kind="error">{messageOf(move.error)}</Notice>}
      {move.data && <MoveResult result={move.data} />}
      {canMove && (
        <div className="my-3 flex flex-wrap items-center gap-4">
          <Button
            disabled={ids.length === 0 || ids.length > MAX_TOGETHER || move.isPending}
            onClick={() => setIsConfirming(true)}
          >
            Mark {ids.length || ''} as {orderStatusLabels[next].toLowerCase()}
          </Button>
          <Button
            variant="ghost"
            className="px-0"
            onClick={() => setChosen(ids.length > 0 ? [] : shown)}
          >
            {ids.length > 0 ? 'Choose none' : `Choose ${shown.length}`}
          </Button>
        </div>
      )}
      <div className="overflow-x-auto">
        <table className="w-full min-w-2xl text-left text-sm">
          <thead className="border-b border-border text-muted-foreground">
            <tr>
              {canMove && (
                <th className="w-10">
                  <span className="sr-only">Choose</span>
                </th>
              )}
              {['Order', 'Customer', 'Delivery', 'Total', 'Status'].map((heading) => (
                <th key={heading} className="py-3 pr-4 font-medium">
                  {heading}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {items.map((order) => (
              <tr key={order.id} className="align-top">
                {canMove && (
                  <td className="py-3">
                    <input
                      type="checkbox"
                      className="size-5 accent-primary"
                      aria-label={`Choose ${order.number}`}
                      checked={ids.includes(order.id)}
                      onChange={(event) =>
                        setChosen(
                          event.target.checked
                            ? [...ids, order.id]
                            : ids.filter((id) => id !== order.id),
                        )
                      }
                    />
                  </td>
                )}
                <td className="py-3 pr-4">
                  <Link to={`/orders/${order.id}`} className="font-semibold text-primary underline">
                    {order.number}
                  </Link>
                  <span className="block text-muted-foreground">
                    {formatInstant(order.placedAt)}
                  </span>
                </td>
                <td className="py-3 pr-4">{order.customerName}</td>
                <td className="py-3 pr-4">
                  {formatDate(order.date)}, {order.slotName}
                  <span className="block text-muted-foreground">{order.zoneName}</span>
                </td>
                <td className="py-3 pr-4">{formatPaise(order.totalPaise)}</td>
                <td className="py-3">{orderStatusLabels[order.status]}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {isConfirming && next && (
        <Dialog
          title={`Mark ${ids.length} as ${orderStatusLabels[next].toLowerCase()}?`}
          onClose={() => setIsConfirming(false)}
        >
          <p className="mb-6 text-muted-foreground">
            {next === 'DELIVERED'
              ? 'Each customer gets an email that the order was delivered.'
              : 'Customers see the new status on their order.'}
          </p>
          <DialogButtons onClose={() => setIsConfirming(false)}>
            <Button disabled={move.isPending} onClick={() => move.mutate()}>
              Yes, mark them
            </Button>
          </DialogButtons>
        </Dialog>
      )}
    </div>
  );
}

function MoveResult({ result }: { result: ChangeStepResult }) {
  return (
    <Notice kind={result.problems.length + result.warnings.length > 0 ? 'error' : 'info'}>
      {result.changed === 1 ? '1 order was' : `${result.changed} orders were`} updated.
      {[...result.problems, ...result.warnings].map(({ number, message }) => (
        <span key={number} className="block">
          {number}: {message}
        </span>
      ))}
    </Notice>
  );
}

function Settings() {
  const settings = useQuery({
    queryKey: settingsKey,
    queryFn: ({ signal }) => apiGet('/admin/order-settings', orderSettingsSchema, signal),
  });
  return (
    <section className="mt-12 max-w-md" aria-labelledby="settings-heading">
      <h2 id="settings-heading" className="text-lg font-semibold">
        Order settings
      </h2>
      <p className="mt-1 text-muted-foreground">Changes apply to new orders only.</p>
      {settings.isError && (
        <LoadError error={settings.error} onRetry={() => void settings.refetch()} />
      )}
      {settings.data && <SettingsForm settings={settings.data} />}
    </section>
  );
}

function SettingsForm({ settings }: { settings: OrderSettings }) {
  const queryClient = useQueryClient();
  const [saved, setSaved] = useState(false);
  const form = useForm(
    orderSettingsSchema,
    async (values) => {
      setSaved(false);
      await apiSend('PUT', '/admin/order-settings', values);
      await queryClient.invalidateQueries({ queryKey: settingsKey });
      setSaved(true);
    },
    (values) => ({
      ...values,
      deliveryFeePaise: rupeesToPaise(String(values.deliveryFeePaise)),
      minOrderPaise: rupeesToPaise(String(values.minOrderPaise)),
    }),
  );
  const { errors } = form;
  return (
    <form {...form.formProps} className="mt-4 space-y-5">
      {form.formError && <Notice kind="error">{form.formError}</Notice>}
      {saved && <Notice>Settings saved.</Notice>}
      <TextField
        label="Delivery fee in rupees"
        name="deliveryFeePaise"
        inputMode="decimal"
        defaultValue={settings.deliveryFeePaise / 100}
        error={errors.deliveryFeePaise}
      />
      <TextField
        label="Smallest order in rupees"
        name="minOrderPaise"
        inputMode="decimal"
        defaultValue={settings.minOrderPaise / 100}
        hint="Before the delivery fee. Enter 0 for none."
        error={errors.minOrderPaise}
      />
      <TextField
        label="Minutes to pay"
        name="paymentMinutes"
        type="number"
        min={5}
        max={60}
        defaultValue={settings.paymentMinutes}
        hint="An unpaid order holds its delivery place this long."
        error={errors.paymentMinutes}
      />
      <TextField
        label="Largest quantity of one item"
        name="maxQuantity"
        type="number"
        min={1}
        defaultValue={settings.maxQuantity}
        error={errors.maxQuantity}
      />
      <Button type="submit" variant="outline" disabled={form.isSubmitting}>
        Save settings
      </Button>
    </form>
  );
}
