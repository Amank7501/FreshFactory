import {
  approveReturnSchema,
  balanceReturnSchema,
  balanceReturnStatuses,
  balanceReturnStatusLabels,
  balanceReturnStatusSchema,
  formatInstant,
  formatPaise,
  hasPermission,
  listOf,
  planReasonSchema,
  type BalanceReturn,
} from '@freshfactory/contracts';
import {
  apiGet,
  apiSend,
  Button,
  Dialog,
  LoadError,
  Loading,
  Notice,
  TextAreaField,
  TextField,
  useForm,
} from '@freshfactory/ui';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { DialogButtons } from '../dialog-buttons.js';
import { useStaff } from '../session.js';
import { TabLinks } from '../tab-links.js';

function useDecide(id: string, onClose: () => void) {
  const queryClient = useQueryClient();
  return async (decision: 'approve' | 'decline', body: unknown) => {
    await apiSend('POST', `/admin/balance-returns/${id}/${decision}`, body);
    await Promise.all(
      [['balance-returns'], ['customers'], ['dashboard']].map((queryKey) =>
        queryClient.invalidateQueries({ queryKey }),
      ),
    );
    onClose();
  };
}

export function BalanceReturnsPage() {
  const canDecide = hasPermission(useStaff().role, 'refunds.approve');
  const [params] = useSearchParams();
  const status = balanceReturnStatusSchema.catch('PENDING').parse(params.get('status'));
  const requests = useQuery({
    queryKey: ['balance-returns', status],
    queryFn: ({ signal }) =>
      apiGet(`/admin/balance-returns?status=${status}`, listOf(balanceReturnSchema), signal),
  });
  return (
    <>
      <Link to="/tickets" className="text-sm font-semibold text-primary underline">
        Tickets
      </Link>
      <h1 className="mt-3 text-2xl font-bold">Balance returns</h1>
      <p className="mt-1 text-muted-foreground">Requests to give back unused prepaid money.</p>
      <TabLinks
        label="Request status"
        current={`?status=${status}`}
        tabs={balanceReturnStatuses.map((value) => ({
          to: `?status=${value}`,
          label: balanceReturnStatusLabels[value],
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

function Request({ request, canDecide }: { request: BalanceReturn; canDecide: boolean }) {
  const [open, setOpen] = useState<'approve' | 'decline' | null>(null);
  const close = () => setOpen(null);
  const { customer, status, transferPaise } = request;
  return (
    <li className="flex flex-wrap items-start justify-between gap-4 py-4">
      <div>
        <p>
          <span className="font-semibold">{formatPaise(request.amountPaise)}</span> to{' '}
          <Link to={`/customers/${customer.id}`} className="font-semibold text-primary underline">
            {customer.name}
          </Link>
          , balance now {formatPaise(request.balancePaise)}
        </p>
        {request.reason && <p>{request.reason}</p>}
        {transferPaise > 0 && (
          <p>
            {formatPaise(transferPaise)} by bank transfer
            {request.transferReference && `, reference ${request.transferReference}`}
          </p>
        )}
        <p className="text-sm text-muted-foreground">
          Asked by {request.requestedBy ?? 'the customer'}, {formatInstant(request.requestedAt)}
        </p>
        {request.decidedAt && (
          <p className="text-sm text-muted-foreground">
            {balanceReturnStatusLabels[status]}
            {request.decidedBy && ` by ${request.decidedBy}`}, {formatInstant(request.decidedAt)}
            {request.decisionReason && `: ${request.decisionReason}`}
            {status === 'APPROVED' &&
              (request.isComplete ? '. Complete.' : '. The payment provider is sending it.')}
          </p>
        )}
      </div>
      {canDecide && status === 'PENDING' && (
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

function ApproveDialog({ request, onClose }: { request: BalanceReturn; onClose: () => void }) {
  const decide = useDecide(request.id, onClose);
  const form = useForm(approveReturnSchema, (values) => decide('approve', values));
  const { amountPaise, transferPaise, customer } = request;
  const isAllTransfer = transferPaise === amountPaise;
  return (
    <Dialog title={`Return ${formatPaise(amountPaise)}?`} onClose={onClose}>
      <form {...form.formProps} className="space-y-5">
        {!isAllTransfer && (
          <p className="text-muted-foreground">
            {formatPaise(amountPaise - transferPaise)} goes to the way {customer.name} paid. This
            cannot be undone.
          </p>
        )}
        {form.formError && <Notice kind="error">{form.formError}</Notice>}
        {transferPaise > 0 && (
          <>
            <p>
              {formatPaise(transferPaise)} cannot go back to the original payment. Send it by bank
              transfer first, then enter the reference.
            </p>
            <TextField
              label="Bank transfer reference"
              name="transferReference"
              error={form.errors.transferReference}
            />
          </>
        )}
        <DialogButtons onClose={onClose}>
          <Button type="submit" disabled={form.isSubmitting}>
            Return the money
          </Button>
        </DialogButtons>
      </form>
    </Dialog>
  );
}

function DeclineDialog({ request, onClose }: { request: BalanceReturn; onClose: () => void }) {
  const decide = useDecide(request.id, onClose);
  const form = useForm(planReasonSchema, (values) => decide('decline', values));
  return (
    <Dialog title="Decline this request?" onClose={onClose}>
      <form {...form.formProps} className="space-y-5">
        <p className="text-muted-foreground">
          The money stays in the balance, and the customer gets an email without the reason.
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
