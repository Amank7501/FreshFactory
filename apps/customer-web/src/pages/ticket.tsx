import {
  formatInstant,
  ticketMessageInputSchema,
  ticketSchema,
  ticketStatusLabels,
  ticketTypeLabels,
  type Ticket,
} from '@freshfactory/contracts';
import {
  ApiError,
  apiGet,
  apiSend,
  Button,
  cn,
  LoadError,
  Loading,
  Notice,
  TextAreaField,
  useForm,
} from '@freshfactory/ui';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useLocation, useParams } from 'react-router';
import { RefundLines } from '../refund-lines.js';
import { usePublicConfig } from '../session.js';
import { TicketPhotos } from '../ticket-photos.js';
import { NotFoundPage } from './not-found.js';

const REFRESH_EVERY_MS = 30_000;

export function TicketPage() {
  const { id = '' } = useParams();
  const query = useQuery({
    queryKey: ['tickets', id],
    queryFn: ({ signal }) => apiGet(`/tickets/${encodeURIComponent(id)}`, ticketSchema, signal),
    refetchInterval: REFRESH_EVERY_MS,
  });
  if (query.isPending) return <Loading />;
  if (!query.data) {
    if (query.error instanceof ApiError && query.error.status === 404) return <NotFoundPage />;
    return <LoadError error={query.error} onRetry={() => void query.refetch()} />;
  }
  return <TicketDetail ticket={query.data} />;
}

function TicketDetail({ ticket }: { ticket: Ticket }) {
  const queryClient = useQueryClient();
  const { data: config } = usePublicConfig();
  const justSent = (useLocation().state as { justSent?: boolean } | null)?.justSent === true;
  const isSolved = ticket.status === 'SOLVED';
  const show = (next: Ticket) => {
    queryClient.setQueryData(['tickets', ticket.id], next);
    void queryClient.invalidateQueries({ queryKey: ['tickets'], exact: true });
    void queryClient.invalidateQueries({ queryKey: ['orders'] });
  };
  return (
    <>
      <Link
        to={`/orders/${ticket.order.id}`}
        className="text-sm font-semibold text-primary underline"
      >
        Order {ticket.order.number}
      </Link>
      <h1 className="mt-3 text-2xl font-bold">{ticketTypeLabels[ticket.type]}</h1>
      <p className="text-muted-foreground">
        {ticket.number}, {ticketStatusLabels[ticket.status].toLowerCase()}
      </p>
      <div className="mt-4 space-y-4">
        {justSent && ticket.status === 'OPEN' && (
          <Notice>We have your report. We will reply here and by email.</Notice>
        )}
        {ticket.refunds.length > 0 && (
          <Notice>
            <strong className="block">Refund</strong>
            <RefundLines refunds={ticket.refunds} />
          </Notice>
        )}
        {ticket.result && (
          <Notice>
            <strong className="block">Solved</strong>
            {ticket.result}
          </Notice>
        )}
      </div>
      <ol className="mt-6 space-y-3" aria-label="Conversation">
        {ticket.messages.map((message) => (
          <li
            key={message.id}
            className={cn(
              'max-w-[85%] rounded-xl px-4 py-3',
              message.from === 'CUSTOMER'
                ? 'ml-auto bg-primary/10'
                : 'border border-border bg-card',
            )}
          >
            <p className="text-sm text-muted-foreground">
              {message.from === 'CUSTOMER' ? 'You' : 'Support'}, {formatInstant(message.at)}
            </p>
            <p className="break-words whitespace-pre-line">{message.text}</p>
          </li>
        ))}
      </ol>
      {config && (
        <TicketPhotos ticket={ticket} maxPhotoMb={config.support.maxPhotoMb} onChange={show} />
      )}
      {ticket.canReply ? (
        <ReplyForm ticket={ticket} isSolved={isSolved} onSent={show} />
      ) : (
        <p className="mt-8 text-muted-foreground">This ticket is closed.</p>
      )}
    </>
  );
}

function ReplyForm({
  ticket,
  isSolved,
  onSent,
}: {
  ticket: Ticket;
  isSolved: boolean;
  onSent: (next: Ticket) => void;
}) {
  const [sent, setSent] = useState(0);
  const form = useForm(ticketMessageInputSchema, async (values) => {
    onSent(ticketSchema.parse(await apiSend('POST', `/tickets/${ticket.id}/messages`, values)));
    setSent((count) => count + 1);
  });
  return (
    <form {...form.formProps} className="mt-8 space-y-3">
      {form.formError && <Notice kind="error">{form.formError}</Notice>}
      <TextAreaField
        key={sent}
        label={isSolved ? 'Still not right?' : 'Your reply'}
        name="text"
        hint={isSolved ? 'Sending a message opens this ticket again.' : undefined}
        error={form.errors.text}
      />
      <Button type="submit" variant="outline" disabled={form.isSubmitting}>
        {isSolved ? 'Send and reopen' : 'Send reply'}
      </Button>
    </form>
  );
}
