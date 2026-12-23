import {
  addDays,
  businessDate,
  confirmSupplySchema,
  demandSchema,
  formatDate,
  formatInstant,
  formatMinutes,
  formatQuantity,
  milkNeeded,
  type Demand,
  type SupplyPlan,
} from '@freshfactory/contracts';
import {
  apiGet,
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
import { useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { DialogButtons } from '../dialog-buttons.js';
import { toNumber } from '../numbers.js';

type Slot = Demand['slots'][number];
type Product = Slot['products'][number];

const amountOf = (product: Product) => product.fromPlans + product.fromOrders;
const milkOf = (product: Product, bufferPercent: number) =>
  product.milkMlPerMeasure === null
    ? null
    : milkNeeded(amountOf(product), product.unit, product.milkMlPerMeasure, bufferPercent);
const milk = (ml: number) => (ml < 0 ? `-${formatQuantity(-ml, 'ML')}` : formatQuantity(ml, 'ML'));
const sum = (values: (number | null)[]) =>
  values.reduce<number>((total, value) => total + (value ?? 0), 0);

export function DemandPage() {
  const [params, setParams] = useSearchParams();
  const date = params.get('date') || addDays(businessDate(new Date()), 1);
  const demand = useQuery({
    queryKey: ['demand', date],
    queryFn: ({ signal }) =>
      apiGet(`/admin/demand?date=${encodeURIComponent(date)}`, demandSchema, signal),
  });
  return (
    <>
      <h1 className="text-2xl font-bold">
        Demand{demand.data && ` for ${formatDate(demand.data.date)}`}
      </h1>
      <p className="mt-1 text-muted-foreground print:hidden">
        What plans and orders need, and the milk to make it.
      </p>
      <div className="mt-6 flex flex-wrap items-end gap-3 print:hidden">
        <TextField
          label="Delivery date"
          type="date"
          value={date}
          onChange={(event) => event.target.value && setParams({ date: event.target.value })}
        />
        <Button variant="outline" onClick={() => window.print()}>
          Print
        </Button>
      </div>
      {demand.isPending && <Loading />}
      {demand.isError && <LoadError error={demand.error} onRetry={() => void demand.refetch()} />}
      {demand.data?.slots.length === 0 && (
        <p className="mt-6 text-muted-foreground">Nothing is needed for this date yet.</p>
      )}
      {demand.data?.slots.map((slot) => (
        <SlotDemand
          key={slot.slotId}
          date={demand.data.date}
          bufferPercent={demand.data.bufferPercent}
          slot={slot}
        />
      ))}
    </>
  );
}

function SlotDemand({
  date,
  bufferPercent,
  slot,
}: {
  date: string;
  bufferPercent: number;
  slot: Slot;
}) {
  const [isConfirming, setIsConfirming] = useState(false);
  const { products, supplyPlan } = slot;
  const headingId = `slot-${slot.slotId}`;
  const totalMilk = sum(products.map((product) => milkOf(product, bufferPercent)));
  const unknown = products.filter((p) => p.milkMlPerMeasure === null).map((p) => p.name);
  const hasChanged = supplyPlan !== null && isDifferent(products, supplyPlan);
  return (
    <section className="mt-10 max-w-4xl break-inside-avoid" aria-labelledby={headingId}>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2 id={headingId} className="text-lg font-semibold">
            {slot.zoneName}, {slot.slotName}
          </h2>
          <p className="text-muted-foreground">
            {formatMinutes(slot.startMinute)} to {formatMinutes(slot.endMinute)}.{' '}
            {slot.isFinal
              ? 'Orders are closed.'
              : `Can change until ${formatInstant(slot.cutoffAt)}.`}
          </p>
        </div>
        {slot.isFinal && products.length > 0 && (!supplyPlan || hasChanged) && (
          <Button className="print:hidden" onClick={() => setIsConfirming(true)}>
            {supplyPlan ? 'Confirm again' : 'Confirm supply'}
          </Button>
        )}
      </div>
      {products.length > 0 && (
        <div className="mt-3 overflow-x-auto">
          <table className="w-full min-w-xl text-left text-sm">
            <Head titles={['Product', 'Plans', 'Orders', 'Total', `Milk with ${bufferPercent}%`]} />
            <tbody className="divide-y divide-border">
              {products.map((product) => {
                const needed = milkOf(product, bufferPercent);
                return (
                  <tr key={product.productId}>
                    <td className="py-2">{product.name}</td>
                    <Cell>{formatQuantity(product.fromPlans, product.unit)}</Cell>
                    <Cell>{formatQuantity(product.fromOrders, product.unit)}</Cell>
                    <Cell isStrong>{formatQuantity(amountOf(product), product.unit)}</Cell>
                    <Cell isStrong>
                      {needed === null ? (
                        <Link
                          to={`/products/${product.productId}`}
                          className="text-primary underline"
                        >
                          Set the milk figure
                        </Link>
                      ) : (
                        milk(needed)
                      )}
                    </Cell>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <p className="mt-2 text-right font-semibold">
        {unknown.length < products.length && `Milk needed: ${milk(totalMilk)}`}
        {unknown.length > 0 && (
          <span className="block font-medium text-destructive">
            Not counted, because the milk figure is missing: {unknown.join(', ')}
          </span>
        )}
      </p>
      {supplyPlan && <Confirmed plan={supplyPlan} hasChanged={hasChanged} />}
      {isConfirming && (
        <ConfirmDialog
          date={date}
          slot={slot}
          bufferPercent={bufferPercent}
          onClose={() => setIsConfirming(false)}
        />
      )}
    </section>
  );
}

/** An order can still be cancelled or replaced after the plan was confirmed. */
function isDifferent(products: Product[], { lines }: SupplyPlan): boolean {
  const confirmed = new Map(lines.map((line) => [line.productId, line.amount]));
  return (
    confirmed.size !== products.length ||
    products.some((product) => confirmed.get(product.productId) !== amountOf(product))
  );
}

function Head({ titles }: { titles: string[] }) {
  return (
    <thead className="border-b border-border text-muted-foreground">
      <tr>
        {titles.map((title, index) => (
          <th key={title} className={`py-2 font-medium ${index > 0 ? 'text-right' : ''}`}>
            {title}
          </th>
        ))}
      </tr>
    </thead>
  );
}

function Cell({ isStrong, children }: { isStrong?: boolean; children: React.ReactNode }) {
  return (
    <td className={`py-2 text-right tabular-nums ${isStrong ? 'font-semibold' : ''}`}>
      {children}
    </td>
  );
}

function Confirmed({ plan, hasChanged }: { plan: SupplyPlan; hasChanged: boolean }) {
  return (
    <section className="mt-4 rounded-lg border border-border p-4" aria-label="Confirmed supply">
      <h3 className="font-semibold">
        Confirmed supply: {milk(sum(plan.lines.map((l) => l.milkMl)))}
      </h3>
      <p className="text-sm text-muted-foreground">
        By {plan.confirmedBy}, {formatInstant(plan.confirmedAt)}, with a {plan.bufferPercent}%
        buffer{plan.version > 1 && `. Version ${plan.version}`}
      </p>
      {hasChanged && (
        <div className="mt-3">
          <Notice kind="error">Orders have changed since this was confirmed.</Notice>
        </div>
      )}
      <div className="mt-2 overflow-x-auto">
        <table className="w-full min-w-md text-left text-sm">
          <Head titles={['Product', 'Amount', 'Correction', 'Milk']} />
          <tbody className="divide-y divide-border">
            {plan.lines.map((line) => (
              <tr key={line.productId}>
                <td className="py-2">
                  {line.name}
                  {line.reason && (
                    <span className="block text-muted-foreground">{line.reason}</span>
                  )}
                </td>
                <Cell>{formatQuantity(line.amount, line.unit)}</Cell>
                <Cell>
                  {line.adjustmentMl === 0
                    ? 'None'
                    : `${line.adjustmentMl > 0 ? '+' : ''}${milk(line.adjustmentMl)}`}
                </Cell>
                <Cell isStrong>{line.milkMl === null ? 'Not set' : milk(line.milkMl)}</Cell>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function ConfirmDialog({
  date,
  slot,
  bufferPercent,
  onClose,
}: {
  date: string;
  slot: Slot;
  bufferPercent: number;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const withMilk = slot.products.filter((product) => product.milkMlPerMeasure !== null);
  const previous = new Map(slot.supplyPlan?.lines.map((line) => [line.productId, line]));
  const form = useForm(
    confirmSupplySchema,
    async (values) => {
      const next = demandSchema.parse(await apiSend('POST', '/admin/supply-plans', values));
      queryClient.setQueryData(['demand', date], next);
      onClose();
    },
    (values, data) => ({
      date,
      slotId: slot.slotId,
      version: slot.supplyPlan?.version ?? 0,
      bufferPercent: toNumber(values.bufferPercent),
      adjustments: withMilk
        .map(({ productId }) => {
          const litres = String(data.get(`ml-${productId}`)).trim();
          return {
            productId,
            ml: litres === '' ? 0 : Math.round(Number(litres) * 1000),
            reason: data.get(`reason-${productId}`),
          };
        })
        .filter(({ ml }) => ml !== 0),
    }),
  );
  return (
    <Dialog title="Confirm supply" onClose={onClose}>
      <form {...form.formProps} className="space-y-5">
        <p className="text-muted-foreground">
          {slot.zoneName}, {slot.slotName}, {formatDate(date)}. This saves the figures. It does not
          change any customer's order.
        </p>
        {form.formError && <Notice kind="error">{form.formError}</Notice>}
        <TextField
          label="Milk buffer in percent"
          name="bufferPercent"
          type="number"
          min={0}
          max={100}
          defaultValue={slot.supplyPlan?.bufferPercent ?? bufferPercent}
          error={form.errors.bufferPercent}
        />
        {withMilk.map((product) => {
          const before = previous.get(product.productId);
          return (
            <fieldset key={product.productId} className="space-y-3 border-t border-border pt-4">
              <legend className="sr-only">{product.name}</legend>
              <TextField
                label={`${product.name}: more or less milk in litres`}
                name={`ml-${product.productId}`}
                inputMode="text"
                defaultValue={before?.adjustmentMl ? before.adjustmentMl / 1000 : ''}
                hint="Optional. For less, write a minus, such as -2."
              />
              <TextField
                label={`${product.name}: reason`}
                name={`reason-${product.productId}`}
                defaultValue={before?.reason ?? ''}
                hint="Needed only with a correction."
              />
            </fieldset>
          );
        })}
        <DialogButtons onClose={onClose}>
          <Button type="submit" disabled={form.isSubmitting}>
            Confirm supply
          </Button>
        </DialogButtons>
      </form>
    </Dialog>
  );
}
