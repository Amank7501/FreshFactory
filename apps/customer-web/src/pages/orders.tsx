import {
  formatDate,
  formatPaise,
  listOf,
  notificationSchema,
  orderSchema,
  orderStatusLabels,
} from '@freshfactory/contracts';
import { apiGet, Button, LoadError, Loading } from '@freshfactory/ui';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';

export const useMessages = () =>
  useQuery({
    queryKey: ['notifications'],
    queryFn: ({ signal }) => apiGet('/me/notifications', listOf(notificationSchema), signal),
  });

export function OrdersPage() {
  const messages = useMessages();
  const unread = messages.data?.items.filter((m) => !m.read).length ?? 0;
  const orders = useInfiniteQuery({
    queryKey: ['orders'],
    initialPageParam: '',
    queryFn: ({ pageParam, signal }) =>
      apiGet(`/orders${pageParam && `?cursor=${pageParam}`}`, listOf(orderSchema), signal),
    getNextPageParam: (page) => page.nextCursor,
  });
  if (orders.isPending) return <Loading />;
  if (orders.isError) {
    return <LoadError error={orders.error} onRetry={() => void orders.refetch()} />;
  }
  const items = orders.data.pages.flatMap((page) => page.items);
  return (
    <>
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold">Orders</h1>
        <Link to="/messages" className="font-semibold text-primary underline">
          Messages{unread > 0 && ` (${unread} new)`}
        </Link>
      </div>
      {items.length === 0 && (
        <p className="mt-4 text-muted-foreground">You have not ordered anything yet.</p>
      )}
      <ul className="mt-4 divide-y divide-border">
        {items.map((order) => (
          <li key={order.id}>
            <Link to={`/orders/${order.id}`} className="group block py-4">
              <span className="flex justify-between gap-4">
                <span className="font-semibold group-hover:underline">{order.number}</span>
                <span className="font-semibold">{formatPaise(order.totalPaise)}</span>
              </span>
              <span className="flex justify-between gap-4 text-muted-foreground">
                <span>For {formatDate(order.date)}</span>
                <span>{orderStatusLabels[order.status]}</span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
      {orders.hasNextPage && (
        <Button
          variant="outline"
          disabled={orders.isFetchingNextPage}
          onClick={() => void orders.fetchNextPage()}
        >
          Show older orders
        </Button>
      )}
    </>
  );
}
