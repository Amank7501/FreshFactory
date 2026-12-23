import {
  adminOrderSchema,
  adminTicketMessageSchema,
  adminTicketSchema,
  formatInstant,
  formatPaise,
  hasPermission,
  isReplaceable,
  orderStatusLabels,
  solveTicketSchema,
  ticketOwnersSchema,
  ticketStatusLabels,
  ticketTypeLabels,
  type AdminTicket,
} from '@freshfactory/contracts';
import {
  apiGet,
  apiSend,
  Button,
  CheckboxField,
  cn,
  Dialog,
  LoadError,
  Loading,
  messageOf,
  Notice,
  SelectField,
  TextAreaField,
  useForm,
} from '@freshfactory/ui';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useParams } from 'react-router';
import { DialogButtons } from '../dialog-buttons.js';
import { RefundRequestDialog, ReplacementDialog } from '../order-dialogs.js';
import { Section } from '../section.js';
import { useStaff } from '../session.js';

const REFRESH_EVERY_MS = 30_000;

export function TicketPage() {
  const { id = '' } = useParams();
  const query = useQuery({
    queryKey: ['tickets', id],
    queryFn: ({ signal }) =>
      apiGet(`/admin/tickets/${encodeURIComponent(id)}`, adminTicketSchema, signal),
    refetchInterval: REFRESH_EVERY_MS,
  });
  if (query.isPending) return <Loading />;
  if (!query.data) return <LoadError error={query.error} onRetry={() => void query.refetch()} />;
  return <TicketDetail ticket={query.data} />;
}

function TicketDetail({ ticket }: { ticket: AdminTicket }) {
  const queryClient = useQueryClient();
  const [isSolving, setIsSolving] = useState(false);
  const isSolved = ticket.status === 'SOLVED';
  const show = (next: unknown) => {
    queryClient.setQueryData(['tickets', ticket.id], adminTicketSchema.parse(next));
    void queryClient.invalidateQueries({ queryKey: ['tickets', 'list'] });
  };
  const owners = useQuery({
    queryKey: ['ticket-owners'],
    queryFn: ({ signal }) => apiGet('/admin/ticket-owners', ticketOwnersSchema, signal),
  });
  const update = useMutation({
    mutationFn: (change: { ownerId?: string | null; status?: 'IN_PROGRESS' }) =>
      apiSend('PATCH', `/admin/tickets/${ticket.id}`, { version: ticket.version, ...change }),
    onSuccess: show,
    // Someone else may have changed it, so show the latest.
    onError: () => queryClient.invalidateQueries({ queryKey: ['tickets', ticket.id] }),
  });
  return (
    <>
      <Link to="/tickets" className="text-sm font-semibold text-primary underline">
        All tickets
      </Link>
      <div className="mt-3 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold">{ticketTypeLabels[ticket.type]}</h1>
          <p className="text-muted-foreground">
            {ticket.urgent && <span className="font-semibold text-destructive">Urgent. </span>}
            {ticket.number}, {ticketStatusLabels[ticket.status].toLowerCase()}, reported{' '}
            {formatInstant(ticket.createdAt)}
          </p>
        </div>
        {isSolved ? (
          <Button
            variant="outline"
            disabled={update.isPending}
            onClick={() => update.mutate({ status: 'IN_PROGRESS' })}
          >
            Reopen
          </Button>
        ) : (
          <Button onClick={() => setIsSolving(true)}>Solve</Button>
        )}
      </div>
      {update.isError && (
        <div className="mt-4">
          <Notice kind="error">{messageOf(update.error)}</Notice>
        </div>
      )}
      <div className="mt-8 grid gap-10 lg:grid-cols-[1.6fr_1fr]">
        <Section title="Conversation">
          <ol className="space-y-4">
            {ticket.messages.map((message) => (
              <li
                key={message.id}
                className={cn(
                  'rounded-lg border border-border px-4 py-3',
                  message.from === 'STAFF' && 'bg-card',
                  message.from === 'NOTE' && 'border-dashed',
                )}
              >
                <p className="text-sm text-muted-foreground">
                  {message.from === 'CUSTOMER' && ticket.customerName}
                  {message.from === 'STAFF' && `${message.staffName}, to the customer`}
                  {message.from === 'NOTE' && `${message.staffName}, staff note`},{' '}
                  {formatInstant(message.at)}
                </p>
                <p className="mt-1 break-words whitespace-pre-line">{message.text}</p>
              </li>
            ))}
          </ol>
          {ticket.result && (
            <div className="mt-4">
              <Notice>
                <strong className="block">Result sent to the customer</strong>
                {ticket.result}
              </Notice>
            </div>
          )}
          <MessageForm ticket={ticket} isSolved={isSolved} onSent={show} />
        </Section>
        <div className="space-y-10">
          <Section title="Owner">
            <SelectField
              key={`${ticket.ownerId}${owners.isSuccess}`}
              label="Who handles it"
              value={ticket.ownerId ?? ''}
              disabled={update.isPending || !owners.isSuccess}
              onChange={(event) => update.mutate({ ownerId: event.target.value || null })}
            >
              <option value="">Nobody yet</option>
              {/* Someone who has left stays visible as the owner. */}
              {ticket.ownerId && !owners.data?.items.some((o) => o.id === ticket.ownerId) && (
                <option value={ticket.ownerId}>{ticket.ownerName}</option>
              )}
              {owners.data?.items.map((owner) => (
                <option key={owner.id} value={owner.id}>
                  {owner.name}
                </option>
              ))}
            </SelectField>
          </Section>
          {ticket.photos.length > 0 && (
            <Section title="Photos">
              <ul className="grid grid-cols-3 gap-2">
                {ticket.photos.map((photo, index) => {
                  const src = `/api/v1/admin/tickets/${ticket.id}/photos/${photo.id}`;
                  return (
                    <li key={photo.id}>
                      <a href={src} target="_blank" rel="noreferrer">
                        <img
                          src={src}
                          alt={`From the customer, ${index + 1} of ${ticket.photos.length}`}
                          width={photo.width}
                          height={photo.height}
                          className="aspect-square w-full rounded-lg object-cover"
                        />
                      </a>
                    </li>
                  );
                })}
              </ul>
            </Section>
          )}
          <OrderPanel ticket={ticket} />
        </div>
      </div>
      {isSolving && (
        <SolveDialog ticket={ticket} onDone={show} onClose={() => setIsSolving(false)} />
      )}
    </>
  );
}

function MessageForm({
  ticket,
  isSolved,
  onSent,
}: {
  ticket: AdminTicket;
  isSolved: boolean;
  onSent: (next: unknown) => void;
}) {
  const [isNote, setIsNote] = useState(false);
  const [sent, setSent] = useState(0);
  // A solved ticket takes notes only.
  const asNote = isNote || isSolved;
  const form = useForm(
    adminTicketMessageSchema,
    async (values) => {
      onSent(await apiSend('POST', `/admin/tickets/${ticket.id}/messages`, values));
      setSent((count) => count + 1);
    },
    (values) => ({ text: values.text, isNote: asNote }),
  );
  return (
    <form {...form.formProps} className="mt-6 space-y-3">
      {form.formError && <Notice kind="error">{form.formError}</Notice>}
      <TextAreaField
        key={sent}
        label={asNote ? 'Staff note' : 'Reply to the customer'}
        name="text"
        hint={asNote ? 'The customer never sees this.' : 'The customer also gets this by email.'}
        error={form.errors.text}
      />
      <div className="flex flex-wrap items-center justify-between gap-4">
        <CheckboxField
          label="Only for staff"
          checked={asNote}
          disabled={isSolved}
          onChange={(event) => setIsNote(event.target.checked)}
        />
        <Button type="submit" variant="outline" disabled={form.isSubmitting}>
          {asNote ? 'Save note' : 'Send reply'}
        </Button>
      </div>
    </form>
  );
}

function OrderPanel({ ticket }: { ticket: AdminTicket }) {
  const { role } = useStaff();
  const [open, setOpen] = useState<'refund' | 'replace' | null>(null);
  const query = useQuery({
    queryKey: ['orders', ticket.order.id],
    queryFn: ({ signal }) => apiGet(`/admin/orders/${ticket.order.id}`, adminOrderSchema, signal),
  });
  const order = query.data;
  return (
    <Section title="Order">
      <p>
        <Link to={`/orders/${ticket.order.id}`} className="font-semibold text-primary underline">
          {ticket.order.number}
        </Link>
        {order && `, ${orderStatusLabels[order.status].toLowerCase()}`}
      </p>
      <p>
        <Link
          to={`/customers/${ticket.customerId}`}
          className="font-semibold text-primary underline"
        >
          {ticket.customerName}
        </Link>
      </p>
      {query.isError && <LoadError error={query.error} onRetry={() => void query.refetch()} />}
      {order && (
        <>
          <p className="mt-2 text-muted-foreground">
            {order.pendingRefundRequest
              ? `${formatPaise(order.pendingRefundRequest.amountPaise)} refund waiting for a decision`
              : `${formatPaise(order.refundablePaise)} can still be refunded`}
          </p>
          <div className="mt-3 flex flex-wrap gap-3">
            {order.refundablePaise > 0 && !order.pendingRefundRequest && (
              <Button variant="outline" onClick={() => setOpen('refund')}>
                Ask for a refund
              </Button>
            )}
            {hasPermission(role, 'orders.replace') && isReplaceable(order.status) && (
              <Button variant="outline" onClick={() => setOpen('replace')}>
                Send a replacement
              </Button>
            )}
          </div>
          {open === 'refund' && (
            <RefundRequestDialog
              orderId={order.id}
              refundablePaise={order.refundablePaise}
              ticketId={ticket.id}
              onClose={() => setOpen(null)}
            />
          )}
          {open === 'replace' && (
            <ReplacementDialog order={order} ticketId={ticket.id} onClose={() => setOpen(null)} />
          )}
        </>
      )}
    </Section>
  );
}

function SolveDialog({
  ticket,
  onDone,
  onClose,
}: {
  ticket: AdminTicket;
  onDone: (next: unknown) => void;
  onClose: () => void;
}) {
  const form = useForm(
    solveTicketSchema,
    async (values) => {
      onDone(await apiSend('POST', `/admin/tickets/${ticket.id}/solve`, values));
      onClose();
    },
    (values) => ({ ...values, version: ticket.version }),
  );
  return (
    <Dialog title="Solve this ticket" onClose={onClose}>
      <form {...form.formProps} className="space-y-5">
        {form.formError && <Notice kind="error">{form.formError}</Notice>}
        <TextAreaField
          label="Result"
          name="result"
          hint="The customer sees this and gets it by email."
          error={form.errors.result}
        />
        <DialogButtons onClose={onClose}>
          <Button type="submit" disabled={form.isSubmitting}>
            Solve and tell the customer
          </Button>
        </DialogButtons>
      </form>
    </Dialog>
  );
}
