import {
  adjustBalanceSchema,
  adminRequestReturnSchema,
  balanceEntryLabels,
  balanceSchema,
  formatInstant,
  formatPaise,
  hasPermission,
  rupeesToPaise,
} from '@freshfactory/contracts';
import {
  apiGet,
  apiSend,
  Button,
  Dialog,
  LoadError,
  Loading,
  Notice,
  SelectField,
  TextAreaField,
  TextField,
  useForm,
} from '@freshfactory/ui';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router';
import { DialogButtons } from './dialog-buttons.js';
import { Section } from './section.js';
import { useStaff } from './session.js';

/** A customer's prepaid money, with what staff may do about it. */
export function BalanceSection({ customerId, search }: { customerId: string; search: string }) {
  const { role } = useStaff();
  const [open, setOpen] = useState<'adjust' | 'return' | null>(null);
  const query = useQuery({
    // Kept under the customer, so changes elsewhere refresh both.
    queryKey: ['customers', customerId, 'balance'],
    queryFn: ({ signal }) =>
      apiGet(`/admin/customers/${encodeURIComponent(customerId)}/balance`, balanceSchema, signal),
  });
  const close = () => setOpen(null);
  return (
    <Section title="Balance and plans">
      {query.isPending && <Loading />}
      {query.isError && <LoadError error={query.error} onRetry={() => void query.refetch()} />}
      {query.data && (
        <>
          <p className="text-2xl font-semibold tabular-nums">
            {formatPaise(query.data.balancePaise)}
          </p>
          {query.data.latestReturn?.status === 'PENDING' && (
            <p>{formatPaise(query.data.latestReturn.amountPaise)} return waiting for a decision</p>
          )}
          <ul className="mt-2 max-h-72 divide-y divide-border overflow-y-auto">
            {query.data.entries.map(({ id, type, amountPaise, at, order }) => (
              <li key={id} className="flex justify-between gap-4 py-2 text-sm">
                <span>
                  {balanceEntryLabels[type]}
                  {order && (
                    <>
                      {' '}
                      <Link
                        to={`/orders/${order.id}`}
                        className="font-semibold text-primary underline"
                      >
                        {order.number}
                      </Link>
                    </>
                  )}
                  <span className="block text-muted-foreground">{formatInstant(at)}</span>
                </span>
                <span className="font-semibold tabular-nums">
                  {amountPaise > 0 && '+'}
                  {formatPaise(amountPaise)}
                </span>
              </li>
            ))}
          </ul>
          <div className="mt-3 flex flex-wrap items-center gap-3">
            {hasPermission(role, 'tickets.handle') &&
              query.data.balancePaise > 0 &&
              query.data.latestReturn?.status !== 'PENDING' && (
                <Button variant="outline" onClick={() => setOpen('return')}>
                  Ask to return money
                </Button>
              )}
            {hasPermission(role, 'balance.adjust') && (
              <Button variant="outline" onClick={() => setOpen('adjust')}>
                Correct balance
              </Button>
            )}
            <Link to="/plans" state={{ search }} className="font-semibold text-primary underline">
              See plans
            </Link>
          </div>
        </>
      )}
      {open === 'adjust' && <AdjustDialog customerId={customerId} onClose={close} />}
      {open === 'return' && <ReturnDialog customerId={customerId} onClose={close} />}
    </Section>
  );
}

function useSaveBalance(customerId: string) {
  const queryClient = useQueryClient();
  return async (path: string, body: unknown) => {
    const next = balanceSchema.parse(
      await apiSend('POST', `/admin/customers/${customerId}/balance/${path}`, body),
    );
    queryClient.setQueryData(['customers', customerId, 'balance'], next);
    void queryClient.invalidateQueries({ queryKey: ['balance-returns'] });
    void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
  };
}

function AdjustDialog({ customerId, onClose }: { customerId: string; onClose: () => void }) {
  const save = useSaveBalance(customerId);
  const [requestKey] = useState(() => crypto.randomUUID());
  const form = useForm(
    adjustBalanceSchema,
    async (values) => {
      await save('adjustments', values);
      onClose();
    },
    ({ direction, amountPaise, reason }) => ({
      requestKey,
      reason,
      amountPaise: rupeesToPaise(String(amountPaise)) * (direction === 'take' ? -1 : 1),
    }),
  );
  return (
    <Dialog title="Correct the balance" onClose={onClose}>
      <form {...form.formProps} className="space-y-5">
        <p className="text-muted-foreground">
          This changes what the customer can spend and tells them by email. No bank payment is made.
        </p>
        {form.formError && <Notice kind="error">{form.formError}</Notice>}
        <SelectField label="Change" name="direction">
          <option value="add">Add money</option>
          <option value="take">Take money away</option>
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
          hint="For staff only. The customer does not see it."
          error={form.errors.reason}
        />
        <DialogButtons onClose={onClose}>
          <Button type="submit" disabled={form.isSubmitting}>
            Correct balance
          </Button>
        </DialogButtons>
      </form>
    </Dialog>
  );
}

function ReturnDialog({ customerId, onClose }: { customerId: string; onClose: () => void }) {
  const save = useSaveBalance(customerId);
  const form = useForm(
    adminRequestReturnSchema,
    async (values) => {
      await save('returns', values);
      onClose();
    },
    (values) => ({ ...values, amountPaise: rupeesToPaise(String(values.amountPaise)) }),
  );
  return (
    <Dialog title="Ask to return money" onClose={onClose}>
      <form {...form.formProps} className="space-y-5">
        <p className="text-muted-foreground">
          The money stays in the balance until an Owner/Admin approves.
        </p>
        {form.formError && <Notice kind="error">{form.formError}</Notice>}
        <TextField
          label="Amount in rupees"
          name="amountPaise"
          inputMode="decimal"
          error={form.errors.amountPaise}
        />
        <TextAreaField
          label="Reason"
          name="reason"
          hint="For staff only. The customer does not see it."
          error={form.errors.reason}
        />
        <DialogButtons onClose={onClose}>
          <Button type="submit" disabled={form.isSubmitting}>
            Send request
          </Button>
        </DialogButtons>
      </form>
    </Dialog>
  );
}
