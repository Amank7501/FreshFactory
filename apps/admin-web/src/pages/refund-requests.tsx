import {
  declineRefundSchema,
  formatInstant,
  formatPaise,
  hasPermission,
  listOf,
  refundRequestSchema,
  refundRequestStatuses,
  refundRequestStatusLabels,
  refundRequestStatusSchema,
  type RefundRequest,
} from '@freshfactory/contracts';
import {
  apiGet,
  apiSend,
  Button,
  Dialog,
  LoadError,
  Loading,
  messageOf,
  Notice,
  TextAreaField,
  useForm,
} from '@freshfactory/ui';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { DialogButtons } from '../dialog-buttons.js';
import { useRefreshOrders } from '../order-dialogs.js';
import { useStaff } from '../session.js';
import { TabLinks } from '../tab-links.js';

export function RefundRequestsPage() {
  const canDecide = hasPermission(useStaff().role, 'refunds.approve');
  const [params] = useSearchParams();
  const status = refundRequestStatusSchema.catch('PENDING').parse(params.get('status'));
  const requests = useQuery({
    queryKey: ['refund-requests', status],
    queryFn: ({ signal }) =>
      apiGet(`/admin/refund-requests?status=${status}`, listOf(refundRequestSchema), signal),
  });
  return (
    <>
      <Link to="/tickets" className="text-sm font-semibold text-primary underline">
        Tickets
      </Link>
      <h1 className="mt-3 text-2xl font-bold">Refund requests</h1>
      <TabLinks
        label="Request status"
        current={`?status=${status}`}
        tabs={refundRequestStatuses.map((value) => ({
          to: `?status=${value}`,
          label: refundRequestStatusLabels[value],
        }))}
      />
      {requests.isPending && <Loading />}
      {requests.isError && (
        <LoadError error={requests.error} onRetry={() => void requests.refetch()} />
      )}
      {requests.data?.items.length === 0 && (
        <p className="mt-6 text-muted-foreground">Nothing here.</p>
      )}
      <ul className="mt-4 divide-y divide-border">
        {requests.data?.items.map((request) => (
          <Request key={request.id} request={request} canDecide={canDecide} />
        ))}
      </ul>
    </>
  );
}

function Request({ request, canDecide }: { request: RefundRequest; canDecide: boolean }) {
  const [open, setOpen] = useState<'approve' | 'decline' | null>(null);
  const close = () => setOpen(null);
  return (
    <li className="flex flex-wrap items-start justify-between gap-4 py-4">
      <div>
        <p>
          <span className="font-semibold">{formatPaise(request.amountPaise)}</span> to{' '}
          {request.customerName} for{' '}
          <Link to={`/orders/${request.order.id}`} className="font-semibold text-primary underline">
            {request.order.number}
          </Link>
          {request.ticket && (
            <>
              {', ticket '}
              <Link
                to={`/tickets/${request.ticket.id}`}
                className="font-semibold text-primary underline"
              >
                {request.ticket.number}
              </Link>
            </>
          )}
        </p>
        <p>{request.reason}</p>
        <p className="text-sm text-muted-foreground">
          Asked by {request.requestedBy}, {formatInstant(request.requestedAt)}
        </p>
        {request.decidedAt && (
          <p className="text-sm text-muted-foreground">
            {refundRequestStatusLabels[request.status]}
            {request.decidedBy && ` by ${request.decidedBy}`}, {formatInstant(request.decidedAt)}
            {request.decisionReason && `: ${request.decisionReason}`}
          </p>
        )}
      </div>
      {canDecide && request.status === 'PENDING' && (
        <div className="flex gap-3">
          <Button variant="outline" onClick={() => setOpen('decline')}>
            Decline
          </Button>
          <Button onClick={() => setOpen('approve')}>Approve</Button>
        </div>
      )}
      {open === 'approve' && <ApproveDialog request={request} onClose={close} />}
      {open === 'decline' && <DeclineDialog request={request} onClose={close} />}
    </li>
  );
}

function ApproveDialog({ request, onClose }: { request: RefundRequest; onClose: () => void }) {
  const refresh = useRefreshOrders();
  const approve = useMutation({
    mutationFn: () => apiSend('POST', `/admin/refund-requests/${request.id}/approve`),
    onSuccess: async () => {
      await refresh();
      onClose();
    },
  });
  return (
    <Dialog title={`Return ${formatPaise(request.amountPaise)}?`} onClose={onClose}>
      <p className="mb-6 text-muted-foreground">
        The money goes to the way {request.customerName} paid, or to their balance if the order came
        from a plan. This cannot be undone.
      </p>
      {approve.isError && <Notice kind="error">{messageOf(approve.error)}</Notice>}
      <div className="mt-6">
        <DialogButtons onClose={onClose}>
          <Button disabled={approve.isPending} onClick={() => approve.mutate()}>
            Return the money
          </Button>
        </DialogButtons>
      </div>
    </Dialog>
  );
}

function DeclineDialog({ request, onClose }: { request: RefundRequest; onClose: () => void }) {
  const refresh = useRefreshOrders();
  const form = useForm(declineRefundSchema, async (values) => {
    await apiSend('POST', `/admin/refund-requests/${request.id}/decline`, values);
    await refresh();
    onClose();
  });
  return (
    <Dialog title="Decline this refund?" onClose={onClose}>
      <form {...form.formProps} className="space-y-5">
        <p className="text-muted-foreground">
          The customer is not told automatically. Reply to their ticket to explain.
        </p>
        {form.formError && <Notice kind="error">{form.formError}</Notice>}
        <TextAreaField
          label="Reason"
          name="reason"
          hint="For staff only."
          error={form.errors.reason}
        />
        <DialogButtons onClose={onClose}>
          <Button type="submit" variant="destructive" disabled={form.isSubmitting}>
            Decline
          </Button>
        </DialogButtons>
      </form>
    </Dialog>
  );
}
