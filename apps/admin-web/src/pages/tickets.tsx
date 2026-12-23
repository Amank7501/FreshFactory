import {
  adminTicketSummarySchema,
  formatInstant,
  hasPermission,
  listOf,
  supportSettingsSchema,
  ticketStatusLabels,
  ticketTypeLabels,
  type SupportSettings,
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
import { TabLinks } from '../tab-links.js';

const settingsKey = ['support-settings'];
const tabs = [
  { to: '?view=open', label: 'To solve', query: 'solved=false' },
  { to: '?view=mine', label: 'Mine', query: 'solved=false&mine=true' },
  { to: '?view=solved', label: 'Solved', query: 'solved=true' },
];

export function TicketsPage() {
  const [params] = useSearchParams();
  const tab = tabs.find((t) => t.to === `?view=${params.get('view')}`) ?? tabs[0]!;
  const tickets = useInfiniteQuery({
    queryKey: ['tickets', 'list', tab.query],
    initialPageParam: '',
    queryFn: ({ pageParam, signal }) =>
      apiGet(
        `/admin/tickets?${tab.query}${pageParam && `&cursor=${pageParam}`}`,
        listOf(adminTicketSummarySchema),
        signal,
      ),
    getNextPageParam: (page) => page.nextCursor,
  });
  const items = tickets.data?.pages.flatMap((page) => page.items) ?? [];
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-2xl font-bold">Tickets</h1>
        <div className="flex flex-wrap gap-x-6">
          <Link to="/refund-requests" className="font-semibold text-primary underline">
            Refund requests
          </Link>
          <Link to="/balance-returns" className="font-semibold text-primary underline">
            Balance returns
          </Link>
        </div>
      </div>
      <TabLinks label="Tickets shown" current={tab.to} tabs={tabs} />
      {tickets.isPending && <Loading />}
      {tickets.isError && (
        <LoadError error={tickets.error} onRetry={() => void tickets.refetch()} />
      )}
      {tickets.isSuccess && items.length === 0 && (
        <p className="mt-6 text-muted-foreground">No tickets here.</p>
      )}
      <ul className="mt-2 divide-y divide-border">
        {items.map((ticket) => (
          <li key={ticket.id} className="flex flex-wrap justify-between gap-x-6 py-3">
            <div>
              <Link to={`/tickets/${ticket.id}`} className="font-semibold text-primary underline">
                {ticketTypeLabels[ticket.type]}
              </Link>
              {ticket.urgent && <span className="ml-2 font-semibold text-destructive">Urgent</span>}
              <p className="text-sm text-muted-foreground">
                {ticket.number} from {ticket.customerName}, order {ticket.order.number}
              </p>
            </div>
            <p className="text-sm text-muted-foreground sm:text-right">
              {ticketStatusLabels[ticket.status]}, {ticket.ownerName ?? 'no owner'}
              <span className="block">{formatInstant(ticket.createdAt)}</span>
            </p>
          </li>
        ))}
      </ul>
      {tickets.hasNextPage && (
        <Button
          variant="outline"
          className="mt-4"
          disabled={tickets.isFetchingNextPage}
          onClick={() => void tickets.fetchNextPage()}
        >
          Show more
        </Button>
      )}
      {hasPermission(useStaff().role, 'orders.settings') && <Settings />}
    </>
  );
}

function Settings() {
  const settings = useQuery({
    queryKey: settingsKey,
    queryFn: ({ signal }) => apiGet('/admin/support-settings', supportSettingsSchema, signal),
  });
  return (
    <section className="mt-12 max-w-md" aria-labelledby="settings-heading">
      <h2 id="settings-heading" className="text-lg font-semibold">
        Support settings
      </h2>
      {settings.isError && (
        <LoadError error={settings.error} onRetry={() => void settings.refetch()} />
      )}
      {settings.data && <SettingsForm settings={settings.data} />}
    </section>
  );
}

const fields: { name: keyof SupportSettings; label: string; hint?: string }[] = [
  {
    name: 'reportDays',
    label: 'Days to report a problem',
    hint: 'Counted from the delivery date.',
  },
  { name: 'reopenDays', label: 'Days to reopen a solved ticket' },
  { name: 'maxPhotos', label: 'Photos per ticket' },
  { name: 'maxPhotoMb', label: 'Largest photo in MB' },
  {
    name: 'photoRetentionDays',
    label: 'Days to keep photos',
    hint: 'Counted from when the ticket is solved. Then they are deleted for good.',
  },
];

function SettingsForm({ settings }: { settings: SupportSettings }) {
  const queryClient = useQueryClient();
  const [saved, setSaved] = useState(false);
  const form = useForm(supportSettingsSchema, async (values) => {
    setSaved(false);
    await apiSend('PUT', '/admin/support-settings', values);
    await queryClient.invalidateQueries({ queryKey: settingsKey });
    setSaved(true);
  });
  return (
    <form {...form.formProps} className="mt-4 space-y-5">
      {form.formError && <Notice kind="error">{form.formError}</Notice>}
      {saved && <Notice>Settings saved.</Notice>}
      {fields.map(({ name, label, hint }) => (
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
