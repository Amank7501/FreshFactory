import {
  balanceEntryLabels,
  balanceSchema,
  createTopUpSchema,
  formatInstant,
  formatPaise,
  requestReturnSchema,
  rupeesToPaise,
  topUpSchema,
  type Balance,
  type PublicConfig,
  type TopUp,
} from '@freshfactory/contracts';
import {
  apiSend,
  Button,
  Dialog,
  LoadError,
  Loading,
  Notice,
  TextField,
  useForm,
} from '@freshfactory/ui';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { Link } from 'react-router';
import { balanceKey, useBalance } from '../balance.js';
import { openRazorpay, startPayment, TestPaymentDialog } from '../payment.js';
import { useCustomer, usePublicConfig } from '../session.js';

const CHECK_EVERY_MS = 4000;
const pathOf = (topUp: TopUp) => `/balance/top-ups/${topUp.id}`;

export function BalancePage() {
  const balance = useBalance();
  const config = usePublicConfig();
  const [isReturning, setIsReturning] = useState(false);
  if (balance.isPending || config.isPending) return <Loading />;
  if (!balance.data) {
    return <LoadError error={balance.error} onRetry={() => void balance.refetch()} />;
  }
  if (config.isError) {
    return <LoadError error={config.error} onRetry={() => void config.refetch()} />;
  }
  const { balancePaise, entries, latestReturn } = balance.data;
  const limits = config.data.subscriptions;
  return (
    <>
      <h1 className="text-2xl font-bold">Balance</h1>
      <p className="mt-2 text-4xl font-bold tabular-nums">{formatPaise(balancePaise)}</p>
      <p className="mt-1 text-muted-foreground">
        Pays for the deliveries in{' '}
        <Link to="/plans" className="font-semibold text-primary underline">
          your plans
        </Link>
        . It never expires.
      </p>
      {limits ? (
        <AddMoney limits={limits} />
      ) : (
        <p className="mt-6">Adding money is not open right now.</p>
      )}
      <section className="mt-10" aria-labelledby="history-heading">
        <h2 id="history-heading" className="text-lg font-semibold">
          History
        </h2>
        {entries.length === 0 && <p className="mt-1 text-muted-foreground">Nothing yet.</p>}
        <ul className="mt-2 divide-y divide-border">
          {entries.map(({ id, type, amountPaise, at, order }) => (
            <li key={id} className="flex justify-between gap-4 py-3">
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
                <span className="block text-sm text-muted-foreground">{formatInstant(at)}</span>
              </span>
              <span className="font-semibold tabular-nums">
                {amountPaise > 0 && '+'}
                {formatPaise(amountPaise)}
              </span>
            </li>
          ))}
        </ul>
      </section>
      {(latestReturn || balancePaise > 0) && (
        <section className="mt-10 border-t border-border pt-6" aria-labelledby="return-heading">
          <h2 id="return-heading" className="text-lg font-semibold">
            Get unused money back
          </h2>
          {latestReturn && <p className="mt-1">{describeReturn(latestReturn)}</p>}
          {balancePaise > 0 && latestReturn?.status !== 'PENDING' && (
            <>
              <p className="mt-1 text-muted-foreground">
                We check each request, then return the money to the way you paid.
              </p>
              <Button variant="outline" className="mt-3" onClick={() => setIsReturning(true)}>
                Ask for money back
              </Button>
            </>
          )}
        </section>
      )}
      {isReturning && (
        <ReturnDialog balancePaise={balancePaise} onClose={() => setIsReturning(false)} />
      )}
    </>
  );
}

function describeReturn({
  amountPaise,
  status,
  isComplete,
}: NonNullable<Balance['latestReturn']>): string {
  const amount = formatPaise(amountPaise);
  if (status === 'PENDING') return `We are checking your request for ${amount}.`;
  if (status === 'DECLINED') {
    return `Your request for ${amount} was declined. The money is still in your balance.`;
  }
  return isComplete
    ? `We returned ${amount}. Your bank may take a few days to show it.`
    : `Your ${amount} is on its way back to you.`;
}

function AddMoney({ limits }: { limits: NonNullable<PublicConfig['subscriptions']> }) {
  const customer = useCustomer();
  const queryClient = useQueryClient();
  const request = useRef({ amountPaise: 0, key: '' });
  const [testing, setTesting] = useState<TopUp | null>(null);
  /** The latest payment, once the customer has tried to pay. */
  const [paid, setPaid] = useState<TopUp | null>(null);

  const show = (topUp: TopUp) => {
    setPaid(topUp);
    if (topUp.status !== 'PAID') return;
    // The next payment of the same amount is a new one.
    request.current = { amountPaise: 0, key: '' };
    void queryClient.invalidateQueries({ queryKey: balanceKey });
  };
  // Some payments are confirmed a little later.
  useQuery({
    queryKey: ['top-ups', paid?.id],
    enabled: paid?.status === 'PENDING',
    refetchInterval: CHECK_EVERY_MS,
    gcTime: 0,
    queryFn: async () => {
      const topUp = topUpSchema.parse(await apiSend('POST', `${pathOf(paid!)}/payment/verify`));
      if (topUp.status !== 'PENDING') show(topUp);
      return topUp;
    },
  });

  const form = useForm(
    createTopUpSchema,
    async (values) => {
      setPaid(null);
      try {
        const topUp = topUpSchema.parse(await apiSend('POST', '/balance/top-ups', values));
        const start = await startPayment(pathOf(topUp));
        if (start.provider === 'test') {
          setTesting(topUp);
          return;
        }
        const result = await openRazorpay(start, 'Money for your balance', customer);
        // Asked even when the window was closed, because some payments finish in another app.
        const checked = topUpSchema.parse(
          await apiSend('POST', `${pathOf(topUp)}/payment/verify`, result ? { result } : {}),
        );
        if (result || checked.status !== 'PENDING') show(checked);
      } catch (error) {
        // A payment that can no longer be used must not be offered again.
        request.current = { amountPaise: 0, key: '' };
        throw error;
      }
    },
    (values) => {
      const amountPaise = rupeesToPaise(String(values.amountPaise));
      // The same amount keeps the same key, so pressing twice cannot start two payments.
      if (request.current.amountPaise !== amountPaise || !request.current.key) {
        request.current = { amountPaise, key: crypto.randomUUID() };
      }
      return { amountPaise, requestKey: request.current.key };
    },
  );
  const { minTopUpPaise, maxTopUpPaise, maxBalancePaise } = limits;
  return (
    <section className="mt-6" aria-label="Add money">
      <form {...form.formProps} className="space-y-4">
        {form.formError && <Notice kind="error">{form.formError}</Notice>}
        {paid?.status === 'PAID' && (
          <Notice>{formatPaise(paid.amountPaise)} was added to your balance.</Notice>
        )}
        {paid?.status === 'PENDING' && (
          <Notice>
            <strong className="block">Checking your payment</strong>
            This can take a few minutes. You can leave this page, and the money is added when the
            payment is confirmed.
          </Notice>
        )}
        {paid?.status === 'FAILED' && (
          <Notice kind="error">The payment did not go through. You can try again.</Notice>
        )}
        <TextField
          label="Amount to add in rupees"
          name="amountPaise"
          inputMode="decimal"
          hint={`From ${formatPaise(minTopUpPaise)} to ${formatPaise(maxTopUpPaise)} at a time. A balance can hold ${formatPaise(maxBalancePaise)}.`}
          error={form.errors.amountPaise}
        />
        <Button
          type="submit"
          className="w-full"
          disabled={form.isSubmitting || paid?.status === 'PENDING'}
        >
          Add money
        </Button>
      </form>
      {testing && (
        <TestPaymentDialog
          path={pathOf(testing)}
          amountPaise={testing.amountPaise}
          schema={topUpSchema}
          onClose={() => setTesting(null)}
          onDone={(topUp) => {
            setTesting(null);
            show(topUp);
          }}
        />
      )}
    </section>
  );
}

function ReturnDialog({ balancePaise, onClose }: { balancePaise: number; onClose: () => void }) {
  const queryClient = useQueryClient();
  const form = useForm(
    requestReturnSchema,
    async (values) => {
      const next = balanceSchema.parse(await apiSend('POST', '/balance/returns', values));
      queryClient.setQueryData(balanceKey, next);
      onClose();
    },
    (values) => ({ amountPaise: rupeesToPaise(String(values.amountPaise)) }),
  );
  return (
    <Dialog title="Ask for money back" onClose={onClose}>
      <form {...form.formProps} className="space-y-5">
        {form.formError && <Notice kind="error">{form.formError}</Notice>}
        <TextField
          label="Amount in rupees"
          name="amountPaise"
          inputMode="decimal"
          defaultValue={balancePaise / 100}
          hint={`Your balance is ${formatPaise(balancePaise)}. Plans need money in it to continue.`}
          error={form.errors.amountPaise}
        />
        <div className="flex justify-end gap-3">
          <Button variant="outline" onClick={onClose}>
            Close
          </Button>
          <Button type="submit" disabled={form.isSubmitting}>
            Send request
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
