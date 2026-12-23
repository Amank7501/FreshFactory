import {
  auditEventSchema,
  listOf,
  staffRoleLabels,
  staffRoleSchema,
  type AuditEvent,
} from '@freshfactory/contracts';
import { apiGet, Button, LoadError, Loading } from '@freshfactory/ui';
import { useInfiniteQuery } from '@tanstack/react-query';

const actionLabels: Record<string, string> = {
  'staff.invited': 'Invited',
  'staff.invitation_revoked': 'Cancelled invitation for',
  'staff.joined': 'Joined as staff:',
  'staff.updated': 'Changed',
  'staff.two_factor_reset': 'Reset 2FA of',
};
const fieldLabels: Record<string, string> = {
  role: 'Role',
  active: 'Active',
  twoFactorEnabled: '2FA',
};

function show(value: unknown): string {
  const role = staffRoleSchema.safeParse(value);
  if (role.success) return staffRoleLabels[role.data];
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  return String(value);
}

function changesIn({ before, after }: AuditEvent): string[] {
  return Object.entries(after ?? {})
    .filter(([key, value]) => before?.[key] !== value)
    .map(([key, value]) => {
      const label = fieldLabels[key] ?? key;
      return before
        ? `${label}: ${show(before[key])} to ${show(value)}`
        : `${label}: ${show(value)}`;
    });
}

export function AuditPage() {
  const events = useInfiniteQuery({
    queryKey: ['audit'],
    initialPageParam: '',
    queryFn: ({ pageParam, signal }) =>
      apiGet(
        `/audit-events${pageParam && `?cursor=${pageParam}`}`,
        listOf(auditEventSchema),
        signal,
      ),
    getNextPageParam: (page) => page.nextCursor ?? undefined,
  });
  if (events.isPending) return <Loading />;
  if (events.isError)
    return <LoadError error={events.error} onRetry={() => void events.refetch()} />;

  const items = events.data.pages.flatMap((page) => page.items);
  return (
    <>
      <h1 className="text-2xl font-bold">Audit log</h1>
      <p className="mt-2 text-muted-foreground">
        Staff changes, newest first. Entries cannot be edited.
      </p>
      {items.length === 0 && <p className="mt-6">Nothing recorded yet.</p>}
      <ol className="mt-6 divide-y divide-border border-y border-border">
        {items.map((event) => (
          <li key={event.id} className="grid gap-x-6 py-3 text-sm sm:grid-cols-[11rem_1fr]">
            <time dateTime={event.occurredAt} className="text-muted-foreground">
              {new Date(event.occurredAt).toLocaleString('en-IN', {
                dateStyle: 'medium',
                timeStyle: 'short',
              })}
            </time>
            <div>
              <p>
                <span className="font-medium">{event.actorName ?? 'Server command'}</span>
                {': '}
                {actionLabels[event.action] ?? event.action} {event.entityLabel}
              </p>
              {changesIn(event).map((change) => (
                <p key={change} className="text-muted-foreground">
                  {change}
                </p>
              ))}
              {event.reason && <p className="text-muted-foreground">Reason: {event.reason}</p>}
            </div>
          </li>
        ))}
      </ol>
      {events.hasNextPage && (
        <Button
          variant="outline"
          className="mt-5"
          disabled={events.isFetchingNextPage}
          onClick={() => void events.fetchNextPage()}
        >
          Show older
        </Button>
      )}
    </>
  );
}
