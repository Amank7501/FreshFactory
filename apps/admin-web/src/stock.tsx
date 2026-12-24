import {
  changeStockSchema,
  formatQuantity,
  hasPermission,
  materialsSchema,
  packStockSchema,
  parseDecimal,
  stockChangeLabels,
  stockOverviewSchema,
  writeOffKinds,
  type ProductUnit,
  type StockSource,
} from '@freshfactory/contracts';
import {
  apiGet,
  apiSend,
  Button,
  Dialog,
  Notice,
  SelectField,
  TextAreaField,
  TextField,
  useForm,
} from '@freshfactory/ui';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { largeUnits } from './batches.js';
import { DialogButtons } from './dialog-buttons.js';
import { useRefreshMilk } from './milk.js';
import { useStaff } from './session.js';
import { TabLinks } from './tab-links.js';

export const usePackStock = () =>
  useQuery({
    queryKey: ['batches', 'stock', 'packs'],
    queryFn: ({ signal }) => apiGet('/admin/stock/packs', packStockSchema, signal),
  });
export const useMaterials = () =>
  useQuery({
    queryKey: ['batches', 'stock', 'materials'],
    queryFn: ({ signal }) => apiGet('/admin/materials', materialsSchema, signal),
  });
export const useStockOverview = () =>
  useQuery({
    queryKey: ['batches', 'stock', 'overview'],
    queryFn: ({ signal }) => apiGet('/admin/stock/overview', stockOverviewSchema, signal),
    refetchInterval: 60_000,
  });

const tabs = [
  { to: '/stock', label: 'Packs' },
  { to: '/stock/bulk', label: 'Milk and unpacked' },
  { to: '/stock/materials', label: 'Materials' },
  { to: '/stock/plan', label: 'What to make' },
  { to: '/stock/changes', label: 'Written off' },
];
export function StockHeading({ current }: { current: string }) {
  return (
    <>
      <h1 className="text-2xl font-bold">Stock</h1>
      <TabLinks label="Stock views" current={current} tabs={tabs} />
    </>
  );
}

export const packCount = (count: number) => (count === 1 ? '1 pack' : `${count} packs`);

interface StockItem {
  source: StockSource;
  id: string;
  number: string;
  /** Null counts packs. */
  unit: ProductUnit | null;
  /** The most that can be written off, and the most that can be put back. */
  left: number;
  removed: number;
}

/** Writes off stock, or puts back what was written off by mistake. */
export function StockButtons(item: StockItem) {
  const [open, setOpen] = useState<'off' | 'back' | null>(null);
  if (!hasPermission(useStaff().role, 'batches.record')) return null;
  const { number, left, removed } = item;
  return (
    <span className="flex flex-wrap gap-x-4">
      {left > 0 && (
        <Button
          variant="ghost"
          className="px-0"
          aria-label={`Write off ${number}`}
          onClick={() => setOpen('off')}
        >
          Write off
        </Button>
      )}
      {removed > 0 && (
        <Button
          variant="ghost"
          className="px-0"
          aria-label={`Put back ${number}`}
          onClick={() => setOpen('back')}
        >
          Put back
        </Button>
      )}
      {open && <ChangeDialog {...item} isBack={open === 'back'} onClose={() => setOpen(null)} />}
    </span>
  );
}

function ChangeDialog({
  source,
  id,
  number,
  unit,
  left,
  removed,
  isBack,
  onClose,
}: StockItem & { isBack: boolean; onClose: () => void }) {
  const refresh = useRefreshMilk();
  const [requestKey] = useState(() => crypto.randomUUID());
  const { name, places } = unit ? largeUnits[unit] : { name: 'packs', places: 0 };
  const most = isBack ? removed : left;
  const form = useForm(
    changeStockSchema,
    async (values) => {
      await apiSend('POST', '/admin/stock/changes', values);
      await refresh();
      onClose();
    },
    (values) => ({
      ...values,
      requestKey,
      source,
      id,
      kind: isBack ? 'PUT_BACK' : values.kind,
      quantity: parseDecimal(String(values.quantity), places),
    }),
  );
  return (
    <Dialog title={isBack ? `Put back ${number}` : `Write off ${number}`} onClose={onClose}>
      <form {...form.formProps} className="space-y-5">
        <p className="text-muted-foreground">
          {isBack
            ? 'Use this when something was written off by mistake. Both records stay.'
            : 'The stock is gone after this. The record stays for good.'}
        </p>
        {!isBack && (
          <SelectField label="What happened" name="kind" error={form.errors.kind}>
            <option value="">Choose</option>
            {writeOffKinds.map((kind) => (
              <option key={kind} value={kind}>
                {stockChangeLabels[kind]}
              </option>
            ))}
          </SelectField>
        )}
        <TextField
          label={`How many ${name}`}
          name="quantity"
          inputMode={places > 0 ? 'decimal' : 'numeric'}
          hint={`At most ${unit ? formatQuantity(most, unit) : packCount(most)}.`}
          error={form.errors.quantity}
        />
        <TextAreaField label="Reason" name="reason" error={form.errors.reason} />
        {form.formError && <Notice kind="error">{form.formError}</Notice>}
        <DialogButtons onClose={onClose}>
          <Button
            type="submit"
            variant={isBack ? undefined : 'destructive'}
            disabled={form.isSubmitting}
          >
            {isBack ? 'Put back' : 'Write off'}
          </Button>
        </DialogButtons>
      </form>
    </Dialog>
  );
}
