import {
  adminSubscriptionSummarySchema,
  formatDate,
  formatQuantity,
  formatWeekdays,
  hasPermission,
  listOf,
  rupeesToPaise,
  subscriptionSettingsSchema,
  subscriptionStatuses,
  subscriptionStatusLabels,
  type SubscriptionSettings,
} from '@freshfactory/contracts';
import {
  apiGet,
  apiSend,
  Button,
  LoadError,
  Loading,
  Notice,
  SelectField,
  TextField,
  useForm,
} from '@freshfactory/ui';
import { useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useLocation, useSearchParams } from 'react-router';
import { toNumber } from '../numbers.js';
import { useStaff } from '../session.js';

const settingsKey = ['subscription-settings'];

export function PlansPage() {
  const { role } = useStaff();
  const [params, setParams] = useSearchParams();
  // Kept out of the address bar, because it is often an email or phone number.
  const search = (useLocation().state as { search?: string } | null)?.search ?? '';
  const status = params.get('status') ?? '';
  const plans = useInfiniteQuery({
    queryKey: ['plans', 'list', status, search],
    initialPageParam: '',
    queryFn: ({ pageParam, signal }) => {
      const query = new URLSearchParams({
        status,
        search,
        ...(pageParam && { cursor: pageParam }),
      });
      return apiGet(
        `/admin/subscriptions?${query}`,
        listOf(adminSubscriptionSummarySchema),
        signal,
      );
    },
    getNextPageParam: (page) => page.nextCursor,
  });
  const items = plans.data?.pages.flatMap((page) => page.items) ?? [];
  return (
    <>
      <h1 className="text-2xl font-bold">Plans</h1>
      <form
        key={`${status}|${search}`}
        role="search"
        className="mt-6 grid max-w-2xl items-end gap-3 sm:grid-cols-[1.5fr_1fr_auto]"
        onSubmit={(event) => {
          event.preventDefault();
          const data = new FormData(event.currentTarget);
          const next = String(data.get('status'));
          setParams(next ? { status: next } : {}, {
            state: { search: String(data.get('search')).trim() },
          });
        }}
      >
        <TextField label="Plan number or customer" name="search" defaultValue={search} />
        <SelectField label="Status" name="status" defaultValue={status}>
          <option value="">Any status</option>
          {subscriptionStatuses.map((value) => (
            <option key={value} value={value}>
              {subscriptionStatusLabels[value]}
            </option>
          ))}
        </SelectField>
        <Button type="submit" variant="outline">
          Find
        </Button>
      </form>
      {plans.isPending && <Loading />}
      {plans.isError && <LoadError error={plans.error} onRetry={() => void plans.refetch()} />}
      {plans.isSuccess && items.length === 0 && (
        <p className="mt-6 text-muted-foreground">
          {search || status ? 'No plan matches this search.' : 'No plans yet.'}
        </p>
      )}
      {items.length > 0 && (
        <div className="mt-6 overflow-x-auto">
          <table className="w-full min-w-3xl text-left text-sm">
            <thead className="border-b border-border text-muted-foreground">
              <tr>
                {['Plan', 'Customer', 'Product', 'Days', 'Next delivery', 'Status'].map((title) => (
                  <th key={title} className="py-2 pr-4 font-medium">
                    {title}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {items.map((plan) => (
                <tr key={plan.id}>
                  <td className="py-3 pr-4">
                    <Link to={`/plans/${plan.id}`} className="font-semibold text-primary underline">
                      {plan.number}
                    </Link>
                  </td>
                  <td className="py-3 pr-4">{plan.customerName}</td>
                  <td className="py-3 pr-4">
                    {plan.quantity} x {plan.product.name},{' '}
                    {formatQuantity(plan.product.size, plan.product.unit)}
                  </td>
                  <td className="py-3 pr-4">{formatWeekdays(plan.weekdays)}</td>
                  <td className="py-3 pr-4">
                    {plan.nextDate ? formatDate(plan.nextDate) : 'None'}
                  </td>
                  <td className="py-3 pr-4">
                    {plan.status === 'ACTIVE' && plan.resumeOn
                      ? `Pause until ${formatDate(plan.resumeOn)}`
                      : subscriptionStatusLabels[plan.status]}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {plans.hasNextPage && (
        <Button
          variant="outline"
          className="mt-4"
          disabled={plans.isFetchingNextPage}
          onClick={() => void plans.fetchNextPage()}
        >
          Show older plans
        </Button>
      )}
      {hasPermission(role, 'orders.settings') && <Settings />}
    </>
  );
}

function Settings() {
  const settings = useQuery({
    queryKey: settingsKey,
    queryFn: ({ signal }) =>
      apiGet('/admin/subscription-settings', subscriptionSettingsSchema, signal),
  });
  return (
    <section className="mt-12 max-w-md" aria-labelledby="settings-heading">
      <h2 id="settings-heading" className="text-lg font-semibold">
        Plan and balance settings
      </h2>
      {settings.isError && (
        <LoadError error={settings.error} onRetry={() => void settings.refetch()} />
      )}
      {settings.data && <SettingsForm settings={settings.data} />}
    </section>
  );
}

const amounts = [
  { name: 'minTopUpPaise', label: 'Smallest amount to add in rupees' },
  { name: 'maxTopUpPaise', label: 'Largest amount to add in rupees' },
  { name: 'maxBalancePaise', label: 'Largest balance in rupees' },
] as const;
const counts = [
  {
    name: 'lowBalanceDeliveries',
    label: 'Coming deliveries the balance should cover',
    hint: 'The customer gets a message when it covers fewer.',
  },
  {
    name: 'maxMissed',
    label: 'Missed deliveries before a plan pauses',
    hint: 'In a row, because the balance was too low.',
  },
  { name: 'maxPauseDays', label: 'Longest pause in days', hint: undefined },
  {
    name: 'bufferPercent',
    label: 'Milk buffer in percent',
    hint: 'Extra milk added to demand. It can be changed for each delivery.',
  },
] as const;

function SettingsForm({ settings }: { settings: SubscriptionSettings }) {
  const queryClient = useQueryClient();
  const [saved, setSaved] = useState(false);
  const form = useForm(
    subscriptionSettingsSchema,
    async (values) => {
      setSaved(false);
      await apiSend('PUT', '/admin/subscription-settings', values);
      await queryClient.invalidateQueries({ queryKey: settingsKey });
      void queryClient.invalidateQueries({ queryKey: ['demand'] });
      setSaved(true);
    },
    (values) =>
      Object.fromEntries([
        ...amounts.map(({ name }) => [name, rupeesToPaise(String(values[name]))]),
        ...counts.map(({ name }) => [name, toNumber(values[name])]),
      ]),
  );
  return (
    <form {...form.formProps} className="mt-4 space-y-5">
      {form.formError && <Notice kind="error">{form.formError}</Notice>}
      {saved && <Notice>Settings saved.</Notice>}
      {amounts.map(({ name, label }) => (
        <TextField
          key={name}
          label={label}
          name={name}
          inputMode="decimal"
          defaultValue={settings[name] / 100}
          error={form.errors[name]}
        />
      ))}
      {counts.map(({ name, label, hint }) => (
        <TextField
          key={name}
          label={label}
          name={name}
          type="number"
          min={0}
          defaultValue={settings[name]}
          hint={hint}
          error={form.errors[name]}
        />
      ))}
      <Button type="submit" variant="outline" disabled={form.isSubmitting}>
        Save settings
      </Button>
    </form>
  );
}
