import {
  formatInstant,
  listOf,
  ticketStatusLabels,
  ticketSummarySchema,
  ticketTypeLabels,
} from '@freshfactory/contracts';
import { apiGet, LoadError, Loading } from '@freshfactory/ui';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';

export function SupportPage() {
  const tickets = useQuery({
    queryKey: ['tickets'],
    queryFn: ({ signal }) => apiGet('/tickets', listOf(ticketSummarySchema), signal),
  });
  if (tickets.isPending) return <Loading />;
  if (tickets.isError) {
    return <LoadError error={tickets.error} onRetry={() => void tickets.refetch()} />;
  }
  return (
    <>
      <h1 className="text-2xl font-bold">Support</h1>
      <p className="mt-2 text-muted-foreground">
        To report a problem, open the order from{' '}
        <Link to="/orders" className="font-semibold text-primary underline">
          your orders
        </Link>
        .
      </p>
      <ul className="mt-4 divide-y divide-border">
        {tickets.data.items.map((ticket) => (
          <li key={ticket.id}>
            <Link to={`/support/${ticket.id}`} className="group block py-4">
              <span className="flex justify-between gap-4">
                <span className="font-semibold group-hover:underline">
                  {ticketTypeLabels[ticket.type]}
                </span>
                <span>{ticketStatusLabels[ticket.status]}</span>
              </span>
              <span className="text-muted-foreground">
                Order {ticket.order.number}, {formatInstant(ticket.createdAt)}
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </>
  );
}
