import {
  businessDate,
  formatFullDate,
  formatInstant,
  formatPaise,
  formatPercent,
  hasPermission,
  milkSessionLabels,
  paySettlementSchema,
  rupeesToPaise,
  settlementAdjustmentSchema,
  settlementSchema,
  settlementStatusLabels,
  type Settlement,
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
  SelectField,
  TextAreaField,
  TextField,
  useForm,
} from '@freshfactory/ui';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { z } from 'zod';
import { Cell, DataTable } from '../data-table.js';
import { DialogButtons } from '../dialog-buttons.js';
import { litres, useRefreshMilk } from '../milk.js';
import { useStaff } from '../session.js';
import { describeRate } from './farmer.js';

type Open = 'adjust' | 'approve' | 'pay' | 'delete';

export function SettlementPage() {
  const { id = '' } = useParams();
  const canApprove = hasPermission(useStaff().role, 'settlements.approve');
  const refresh = useRefreshMilk();
  const [open, setOpen] = useState<Open | null>(null);
  const [error, setError] = useState<string | null>(null);
  const close = () => setOpen(null);
  const query = useQuery({
    queryKey: ['settlements', 'one', id],
    queryFn: ({ signal }) =>
      apiGet(`/admin/settlements/${encodeURIComponent(id)}`, settlementSchema, signal),
  });
  if (query.isPending) return <Loading />;
  if (query.isError) return <LoadError error={query.error} onRetry={() => void query.refetch()} />;

  const settlement = query.data;
  const { farmer, status, lines, adjustments, totalPaise, undecided } = settlement;
  const isDraft = status === 'DRAFT';
  const missingRate = lines.some((line) => line.rate === null);
  const rates = new Map(lines.flatMap(({ rate }) => (rate ? [[rate.startsOn, rate]] : [])));
  const removeAdjustment = async (adjustmentId: string) => {
    setError(null);
    try {
      await apiSend('DELETE', `/admin/settlements/${id}/adjustments/${adjustmentId}`);
      await refresh();
    } catch (e) {
      setError(messageOf(e));
    }
  };
  return (
    <>
      <Link to="/settlements" className="text-sm font-semibold text-primary underline print:hidden">
        All settlements
      </Link>
      <p className="hidden font-bold print:block">FreshFactory milk statement</p>
      <div className="mt-3 flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold">
            {settlement.number} for{' '}
            <Link to={`/farmers/${farmer.id}`} className="underline print:no-underline">
              {farmer.name}
            </Link>
          </h1>
          <p className="text-muted-foreground">
            {formatFullDate(settlement.from)} to {formatFullDate(settlement.to)}.{' '}
            <strong className="text-foreground">{settlementStatusLabels[status]}</strong>
          </p>
        </div>
        <div className="flex flex-wrap gap-3 print:hidden">
          {isDraft && (
            <>
              <Button variant="outline" onClick={() => setOpen('delete')}>
                Delete draft
              </Button>
              <Button variant="outline" onClick={() => setOpen('adjust')}>
                Add correction
              </Button>
              {canApprove && totalPaise !== null && totalPaise >= 0 && (
                <Button onClick={() => setOpen('approve')}>Approve</Button>
              )}
            </>
          )}
          {!isDraft && (
            <Button variant="outline" onClick={() => window.print()}>
              Print statement
            </Button>
          )}
          {status === 'APPROVED' && canApprove && (
            <Button onClick={() => setOpen('pay')}>Mark as paid</Button>
          )}
        </div>
      </div>
      <div className="mt-5 max-w-3xl space-y-3 print:hidden">
        {error && <Notice kind="error">{error}</Notice>}
        {missingRate && (
          <Notice kind="error">
            No rate covers some of these dates. An Owner/Admin can set it on the farmer's page.
          </Notice>
        )}
        {isDraft && undecided > 0 && (
          <Notice>
            {undecided === 1 ? '1 collection is' : `${undecided} collections are`} still waiting or
            on hold, and left out. If accepted later, a later settlement includes it.
          </Notice>
        )}
        {isDraft && totalPaise !== null && totalPaise < 0 && (
          <Notice kind="error">The total is below zero, so this cannot be approved.</Notice>
        )}
      </div>
      <section className="mt-6" aria-label="Accepted milk">
        {lines.length === 0 ? (
          <p>No accepted milk to settle.</p>
        ) : (
          <DataTable
            columns={['Collection', 'Date', '>Milk', '>Fat', '>SNF', '>Per litre', '>Amount']}
            foot={
              <tr>
                <Cell>Milk</Cell>
                <Cell>{null}</Cell>
                <Cell isNumber>{litres(lines.reduce((sum, l) => sum + l.quantityMl, 0))}</Cell>
                <Cell>{null}</Cell>
                <Cell>{null}</Cell>
                <Cell>{null}</Cell>
                <Cell isNumber>
                  {missingRate
                    ? 'Not known'
                    : formatPaise(lines.reduce((sum, l) => sum + (l.amountPaise ?? 0), 0))}
                </Cell>
              </tr>
            }
          >
            {lines.map((line) => (
              <tr key={line.collectionId}>
                <Cell>
                  <Link
                    to={`/collections/${line.collectionId}`}
                    className="font-semibold text-primary underline print:text-foreground print:no-underline"
                  >
                    {line.number}
                  </Link>
                </Cell>
                <Cell>
                  {formatFullDate(line.date)}, {milkSessionLabels[line.session].toLowerCase()}
                </Cell>
                <Cell isNumber>{litres(line.quantityMl)}</Cell>
                <Cell isNumber>{formatPercent(line.fat)}</Cell>
                <Cell isNumber>{formatPercent(line.snf)}</Cell>
                <Cell isNumber>
                  {line.pricePaise === null ? 'No rate' : formatPaise(line.pricePaise)}
                </Cell>
                <Cell isNumber>
                  {line.amountPaise === null ? '' : formatPaise(line.amountPaise)}
                </Cell>
              </tr>
            ))}
          </DataTable>
        )}
      </section>
      {adjustments.length > 0 && (
        <section className="mt-6" aria-labelledby="corrections-heading">
          <h2 id="corrections-heading" className="font-semibold">
            Corrections
          </h2>
          <ul className="divide-y divide-border">
            {adjustments.map((adjustment) => (
              <li key={adjustment.id} className="flex items-center justify-between gap-4 py-2">
                <span>
                  {adjustment.reason}
                  <span className="block text-sm text-muted-foreground print:hidden">
                    Added by {adjustment.by}
                  </span>
                </span>
                <span className="flex items-center gap-4 pr-4 tabular-nums">
                  {isDraft && (
                    <Button variant="ghost" onClick={() => void removeAdjustment(adjustment.id)}>
                      Remove
                    </Button>
                  )}
                  {formatPaise(adjustment.amountPaise)}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
      <p className="mt-4 flex justify-between border-y border-foreground py-3 pr-4 text-lg font-bold">
        <span>Total to pay</span>
        <span className="tabular-nums">
          {totalPaise === null ? 'Not known yet' : formatPaise(totalPaise)}
        </span>
      </p>
      <section className="mt-6 max-w-3xl text-sm" aria-labelledby="rates-heading">
        {rates.size > 0 && (
          <>
            <h2 id="rates-heading" className="font-semibold">
              How the price is worked out
            </h2>
            <ul className="mt-1 space-y-1">
              {[...rates.values()].map((rate) => (
                <li key={rate.startsOn}>
                  From {formatFullDate(rate.startsOn)}: {describeRate(rate)}.
                </li>
              ))}
            </ul>
          </>
        )}
        <p className="mt-4 text-muted-foreground print:hidden">
          Prepared by {settlement.preparedBy}.
          {settlement.approvedAt &&
            ` Approved by ${settlement.approvedBy}, ${formatInstant(settlement.approvedAt)}.`}
          {settlement.paidBy && ` Marked as paid by ${settlement.paidBy}.`}
        </p>
        {settlement.paidOn && (
          <p className="mt-2 font-medium">
            Paid on {formatFullDate(settlement.paidOn)}, reference {settlement.reference}.
          </p>
        )}
      </section>
      {open === 'adjust' && <AdjustDialog settlement={settlement} onClose={close} />}
      {open === 'approve' && <ApproveDialog settlement={settlement} onClose={close} />}
      {open === 'pay' && <PayDialog settlement={settlement} onClose={close} />}
      {open === 'delete' && <DeleteDialog settlement={settlement} onClose={close} />}
    </>
  );
}

interface DialogProps {
  settlement: Settlement;
  onClose: () => void;
}

function useSend({ settlement, onClose }: DialogProps) {
  const refresh = useRefreshMilk();
  return async (path: string, body: unknown) => {
    await apiSend('POST', `/admin/settlements/${settlement.id}/${path}`, body);
    await refresh();
    onClose();
  };
}

function AdjustDialog(props: DialogProps) {
  const send = useSend(props);
  const form = useForm(
    settlementAdjustmentSchema,
    (values) => send('adjustments', values),
    ({ direction, amountPaise, reason }) => ({
      reason,
      amountPaise: rupeesToPaise(String(amountPaise)) * (direction === 'less' ? -1 : 1),
    }),
  );
  return (
    <Dialog title="Add correction" onClose={props.onClose}>
      <form {...form.formProps} className="space-y-5">
        {form.formError && <Notice kind="error">{form.formError}</Notice>}
        <SelectField label="Change" name="direction">
          <option value="more">Pay more</option>
          <option value="less">Pay less</option>
        </SelectField>
        <TextField
          label="Amount in rupees"
          name="amountPaise"
          inputMode="decimal"
          error={form.errors.amountPaise}
        />
        <TextAreaField
          label="Reason"
          name="reason"
          hint="The farmer sees it on the statement."
          error={form.errors.reason}
        />
        <DialogButtons onClose={props.onClose}>
          <Button type="submit" disabled={form.isSubmitting}>
            Add correction
          </Button>
        </DialogButtons>
      </form>
    </Dialog>
  );
}

function ApproveDialog(props: DialogProps) {
  const send = useSend(props);
  // The total this person sees. The API refuses if it has changed since.
  const [{ totalPaise }] = useState(props.settlement);
  const form = useForm(z.object({}), () => send('approve', { totalPaise }));
  return (
    <Dialog title={`Approve ${formatPaise(totalPaise ?? 0)}?`} onClose={props.onClose}>
      <form {...form.formProps} className="space-y-5">
        <p>
          The figures are saved and this milk can no longer change. A later mistake is corrected in
          the next settlement.
        </p>
        {form.formError && <Notice kind="error">{form.formError}</Notice>}
        <DialogButtons onClose={props.onClose}>
          <Button type="submit" disabled={form.isSubmitting}>
            Approve
          </Button>
        </DialogButtons>
      </form>
    </Dialog>
  );
}

function PayDialog(props: DialogProps) {
  const send = useSend(props);
  const { farmer, totalPaise } = props.settlement;
  const form = useForm(paySettlementSchema, (values) => send('pay', values));
  return (
    <Dialog title="Mark as paid" onClose={props.onClose}>
      <form {...form.formProps} className="space-y-5">
        <p>
          The app does not send money. Pay {formatPaise(totalPaise ?? 0)} to {farmer.name} first,
          then enter the reference. This cannot be undone.
        </p>
        {form.formError && <Notice kind="error">{form.formError}</Notice>}
        <TextField
          label="Paid on"
          name="paidOn"
          type="date"
          defaultValue={businessDate(new Date())}
          error={form.errors.paidOn}
        />
        <TextField
          label="Payment reference"
          name="reference"
          hint="Such as the UTR number, or a receipt number for cash."
          error={form.errors.reference}
        />
        <DialogButtons onClose={props.onClose}>
          <Button type="submit" disabled={form.isSubmitting}>
            Mark as paid
          </Button>
        </DialogButtons>
      </form>
    </Dialog>
  );
}

function DeleteDialog({ settlement, onClose }: DialogProps) {
  const navigate = useNavigate();
  const refresh = useRefreshMilk();
  const form = useForm(z.object({}), async () => {
    await apiSend('DELETE', `/admin/settlements/${settlement.id}`);
    await navigate('/settlements', { replace: true });
    await refresh();
  });
  return (
    <Dialog title="Delete this draft?" onClose={onClose}>
      <form {...form.formProps} className="space-y-5">
        <p>The milk stays, and can go into another settlement. Corrections here are lost.</p>
        {form.formError && <Notice kind="error">{form.formError}</Notice>}
        <DialogButtons onClose={onClose}>
          <Button type="submit" variant="destructive" disabled={form.isSubmitting}>
            Delete draft
          </Button>
        </DialogButtons>
      </form>
    </Dialog>
  );
}
