import { formatInstant, type Notification } from '@freshfactory/contracts';
import { apiSend, LoadError, Loading } from '@freshfactory/ui';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { Link } from 'react-router';
import { useMessages } from './orders.js';

export function MessagesPage() {
  const messages = useMessages();
  const queryClient = useQueryClient();
  const hasUnread = messages.data?.items.some((m) => !m.read) ?? false;

  // Read once shown. The list refreshes on leaving, so new messages stay marked while visible.
  useEffect(() => {
    if (!hasUnread) return;
    void apiSend('POST', '/me/notifications/read').catch(() => undefined);
    return () => void queryClient.invalidateQueries({ queryKey: ['notifications'] });
  }, [hasUnread, queryClient]);

  if (messages.isPending) return <Loading />;
  if (messages.isError) {
    return <LoadError error={messages.error} onRetry={() => void messages.refetch()} />;
  }
  return (
    <>
      <h1 className="text-2xl font-bold">Messages</h1>
      {messages.data.items.length === 0 && (
        <p className="mt-4 text-muted-foreground">News about your orders will appear here.</p>
      )}
      <ul className="mt-4 divide-y divide-border">
        {messages.data.items.map((message) => (
          <li key={message.id} className="py-4">
            <Link to={pageOf(message)} className="font-semibold hover:underline">
              {!message.read && <span className="text-primary">New: </span>}
              {message.title}
            </Link>
            <p>{message.text}</p>
            <p className="text-sm text-muted-foreground">{formatInstant(message.createdAt)}</p>
          </li>
        ))}
      </ul>
    </>
  );
}

function pageOf({ ticketId, orderId, subscriptionId }: Notification): string {
  if (ticketId) return `/support/${ticketId}`;
  if (orderId) return `/orders/${orderId}`;
  return subscriptionId ? `/plans/${subscriptionId}` : '/balance';
}
