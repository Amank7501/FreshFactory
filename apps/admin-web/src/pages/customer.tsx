import {
  adminCustomerSchema,
  formatDate,
  formatInstant,
  formatPaise,
  hasPermission,
  orderStatusLabels,
  ticketStatusLabels,
} from '@freshfactory/contracts';
import { apiGet, LoadError, Loading } from '@freshfactory/ui';
import { useQuery } from '@tanstack/react-query';
import { Link, useParams } from 'react-router';
import { BalanceSection } from '../balance-section.js';
import { Section } from '../section.js';
import { useStaff } from '../session.js';

export function CustomerPage() {
  const { id = '' } = useParams();
  const canOpenTickets = hasPermission(useStaff().role, 'tickets.handle');
  const query = useQuery({
    queryKey: ['customers', id],
    queryFn: ({ signal }) =>
      apiGet(`/admin/customers/${encodeURIComponent(id)}`, adminCustomerSchema, signal),
  });
  if (query.isPending) return <Loading />;
  if (query.isError) return <LoadError error={query.error} onRetry={() => void query.refetch()} />;

  const customer = query.data;
  return (
    <>
      <Link to="/customers" className="text-sm font-semibold text-primary underline">
        All customers
      </Link>
      <h1 className="mt-3 text-2xl font-bold">{customer.name || 'No name yet'}</h1>
      <p className="text-muted-foreground">
        {[customer.email, customer.phone].filter(Boolean).join(', ')}
      </p>
      <p className="text-muted-foreground">Joined {formatInstant(customer.joinedAt)}</p>
      <div className="mt-8 grid gap-10 lg:grid-cols-2">
        <Section title="Orders">
          {customer.recentOrders.length === 0 && (
            <p className="text-muted-foreground">No orders yet.</p>
          )}
          <ul className="divide-y divide-border">
            {customer.recentOrders.map((order) => (
              <li key={order.id} className="flex justify-between gap-4 py-2">
                <span>
                  <Link to={`/orders/${order.id}`} className="font-semibold text-primary underline">
                    {order.number}
                  </Link>{' '}
                  for {formatDate(order.date)}
                </span>
                <span className="text-right text-muted-foreground">
                  {orderStatusLabels[order.status]}, {formatPaise(order.totalPaise)}
                </span>
              </li>
            ))}
          </ul>
          {customer.orders > customer.recentOrders.length && (
            <p className="mt-2 text-sm text-muted-foreground">
              Showing the newest {customer.recentOrders.length} of {customer.orders}.
            </p>
          )}
        </Section>
        <BalanceSection customerId={id} search={customer.email} />
        <Section title="Tickets">
          {customer.tickets.length === 0 && <p className="text-muted-foreground">No tickets.</p>}
          <ul className="divide-y divide-border">
            {customer.tickets.map((ticket) => (
              <li key={ticket.id} className="flex justify-between gap-4 py-2">
                {canOpenTickets ? (
                  <Link
                    to={`/tickets/${ticket.id}`}
                    className="font-semibold text-primary underline"
                  >
                    {ticket.number}
                  </Link>
                ) : (
                  ticket.number
                )}
                <span className="text-muted-foreground">
                  {ticketStatusLabels[ticket.status]}, {formatInstant(ticket.createdAt)}
                </span>
              </li>
            ))}
          </ul>
        </Section>
        <Section title="Addresses">
          {customer.addresses.length === 0 && (
            <p className="text-muted-foreground">No saved addresses.</p>
          )}
          <ul className="space-y-3">
            {customer.addresses.map((address) => (
              <li key={address.id}>
                {address.recipientName}, {address.phone}
                <span className="block text-muted-foreground">
                  {[address.line1, address.line2, address.landmark, address.city]
                    .filter(Boolean)
                    .join(', ')}{' '}
                  {address.pincode}
                </span>
              </li>
            ))}
          </ul>
        </Section>
      </div>
    </>
  );
}
