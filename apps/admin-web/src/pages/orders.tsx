import {
  adminOrderSummarySchema,
  formatDate,
  formatInstant,
  formatPaise,
  hasPermission,
  listOf,
  orderSettingsSchema,
  orderStatusLabels,
  rupeesToPaise,
  type OrderSettings,
} from '@freshfactory/contracts';
import {
  apiGet,
  apiSend,
  Button,
  LoadError,
  Loading,
  Notice,
  TextField,
  useForm,
} from '@freshfactory/ui';
import { useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { useStaff } from '../session.js';

const settingsKey = ['order-settings'];

export function OrdersPage() {
  const canChangeSettings = hasPermission(useStaff().role, 'orders.settings');
  const [params, setParams] = useSearchParams();
  const number = params.get('number') ?? '';
  const orders = useInfiniteQuery({
    queryKey: ['orders', 'list', number],
    initialPageParam: '',
    queryFn: ({ pageParam, signal }) => {
      const search = new URLSearchParams({ number, ...(pageParam && { cursor: pageParam }) });
      return apiGet(`/admin/orders?${search}`, listOf(adminOrderSummarySchema), signal);
    },
    getNextPageParam: (page) => page.nextCursor,
  });
  const items = orders.data?.pages.flatMap((page) => page.items) ?? [];
  return (
    <>
      <h1 className="text-2xl font-bold">Orders</h1>
      <form
        role="search"
        className="mt-6 flex max-w-md items-end gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          const value = new FormData(event.currentTarget).get('number');
          setParams(typeof value === 'string' && value.trim() ? { number: value.trim() } : {});
        }}
      >
        <div className="grow">
          <TextField key={number} label="Order number" name="number" defaultValue={number} />
        </div>
        <Button type="submit" variant="outline">
          Find
        </Button>
      </form>
      {orders.isPending && <Loading />}
      {orders.isError && <LoadError error={orders.error} onRetry={() => void orders.refetch()} />}
      {orders.isSuccess && items.length === 0 && (
        <p className="mt-6 text-muted-foreground">
          {number ? `No order matches ${number}.` : 'No orders yet.'}
        </p>
      )}
      {items.length > 0 && (
        <div className="mt-6 overflow-x-auto">
          <table className="w-full min-w-2xl text-left text-sm">
            <thead className="border-b border-border text-muted-foreground">
              <tr>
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
                  <td className="py-3 pr-4">
                    <Link
                      to={`/orders/${order.id}`}
                      className="font-semibold text-primary underline"
                    >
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
      {canChangeSettings && <Settings />}
    </>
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
