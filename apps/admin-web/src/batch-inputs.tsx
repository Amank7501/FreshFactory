import {
  batchInputsSchema,
  formatQuantity,
  parseDecimal,
  productUnits,
  type Batch,
  type ProductUnit,
} from '@freshfactory/contracts';
import {
  apiSend,
  Button,
  Dialog,
  Notice,
  SelectField,
  TextAreaField,
  TextField,
  useForm,
} from '@freshfactory/ui';
import { useState } from 'react';
import { asDecimal, largeUnits } from './batches.js';
import { DialogButtons } from './dialog-buttons.js';
import { useRefreshMilk } from './milk.js';
import { Section } from './section.js';
import { useMaterials } from './stock.js';

/** Materials that went into a batch, and by-products that came out of it. */
export function BatchInputs({ batch, canRecord }: { batch: Batch; canRecord: boolean }) {
  const [isOpen, setIsOpen] = useState(false);
  const { materials, byProducts } = batch;
  return (
    <Section title="Materials and by-products">
      {materials.length + byProducts.length === 0 && (
        <p className="text-muted-foreground">None recorded.</p>
      )}
      <ul className="divide-y divide-border">
        {materials.map(({ lotId, name, number, quantity, unit }) => (
          <li key={lotId} className="flex justify-between gap-4 py-2">
            <span>
              {name}, {number}
            </span>
            <span>{formatQuantity(quantity, unit)} used</span>
          </li>
        ))}
        {byProducts.map(({ name, quantity, unit, outcome }, index) => (
          <li key={index} className="flex justify-between gap-4 py-2">
            <span>
              {name}
              {outcome && <span className="block text-sm text-muted-foreground">{outcome}</span>}
            </span>
            <span>{formatQuantity(quantity, unit)} produced</span>
          </li>
        ))}
      </ul>
      {canRecord && (
        <Button variant="outline" className="mt-3" onClick={() => setIsOpen(true)}>
          {materials.length + byProducts.length === 0 ? 'Record' : 'Change'} materials
        </Button>
      )}
      {isOpen && <InputsDialog batch={batch} onClose={() => setIsOpen(false)} />}
    </Section>
  );
}

/** Rows that can be added and removed. Each keeps its own key, so typed text stays in place. */
function useRows<T>(initial: T[]) {
  const [rows, setRows] = useState(() =>
    initial.map((value, key) => ({ key, value: value as T | null })),
  );
  return {
    rows,
    add: () => setRows([...rows, { key: (rows.at(-1)?.key ?? -1) + 1, value: null }]),
    remove: (key: number) => setRows(rows.filter((row) => row.key !== key)),
  };
}

function InputsDialog({ batch, onClose }: { batch: Batch; onClose: () => void }) {
  // A refresh in the background must not make an old form look up to date.
  const [seen] = useState(batch);
  const refresh = useRefreshMilk();
  const stock = useMaterials().data?.items ?? [];
  const materials = useRows(seen.materials);
  const byProducts = useRows(seen.byProducts);
  const lots = [
    ...seen.materials.map(({ lotId, name, number, unit, available }) => ({
      id: lotId,
      name,
      number,
      unit,
      left: available,
    })),
    ...stock.flatMap(({ name, unit, lots }) =>
      lots
        .filter((lot) => lot.left > 0 && !seen.materials.some((m) => m.lotId === lot.id))
        .map(({ id, number, left }) => ({ id, name, number, unit, left })),
    ),
  ];
  const form = useForm(
    batchInputsSchema,
    async (values) => {
      await apiSend('PUT', `/admin/batches/${seen.id}/inputs`, values);
      await refresh();
      onClose();
    },
    (values) => ({
      version: seen.version,
      reason: values.reason,
      materials: materials.rows.map(({ key }) => {
        const lotId = String(values[`lot-${key}`]);
        const unit = lots.find((lot) => lot.id === lotId)?.unit ?? 'PIECE';
        const { places } = largeUnits[unit];
        return { lotId, quantity: parseDecimal(String(values[`used-${key}`]), places) };
      }),
      byProducts: byProducts.rows.map(({ key }) => {
        const unit = values[`unit-${key}`] as ProductUnit;
        return {
          name: values[`name-${key}`],
          unit,
          quantity: parseDecimal(String(values[`amount-${key}`]), largeUnits[unit].places),
          outcome: values[`outcome-${key}`],
        };
      }),
    }),
  );
  const hasEarlier = seen.materials.length + seen.byProducts.length > 0;
  return (
    <Dialog title="Materials and by-products" onClose={onClose}>
      <form {...form.formProps} className="space-y-5">
        <p className="text-muted-foreground">
          Changing the materials puts released packs on hold until someone decides again.
        </p>
        {lots.length === 0 && (
          <p>No materials are in stock. They are received under Stock, Materials.</p>
        )}
        {materials.rows.map(({ key, value }) => (
          <fieldset key={key} className="space-y-3 rounded-lg border border-border p-3">
            <legend className="sr-only">Material</legend>
            <SelectField label="Material" name={`lot-${key}`} defaultValue={value?.lotId ?? ''}>
              <option value="">Choose</option>
              {lots.map(({ id, name, number, unit, left }) => (
                <option key={id} value={id}>
                  {name}, {number}, {formatQuantity(left, unit)} left
                </option>
              ))}
            </SelectField>
            <TextField
              label="Used, in kilograms, litres or pieces"
              name={`used-${key}`}
              inputMode="decimal"
              defaultValue={value ? asDecimal(value.quantity, largeUnits[value.unit].places) : ''}
            />
            <Button variant="ghost" className="px-0" onClick={() => materials.remove(key)}>
              Remove material
            </Button>
          </fieldset>
        ))}
        {byProducts.rows.map(({ key, value }) => (
          <fieldset key={key} className="space-y-3 rounded-lg border border-border p-3">
            <legend className="sr-only">By-product</legend>
            <TextField
              label="By-product"
              name={`name-${key}`}
              placeholder="Cream"
              defaultValue={value?.name}
            />
            <div className="grid grid-cols-2 gap-3">
              <TextField
                label="Amount"
                name={`amount-${key}`}
                inputMode="decimal"
                defaultValue={value ? asDecimal(value.quantity, largeUnits[value.unit].places) : ''}
              />
              <SelectField label="In" name={`unit-${key}`} defaultValue={value?.unit}>
                {productUnits.map((unit) => (
                  <option key={unit} value={unit}>
                    {largeUnits[unit].name}
                  </option>
                ))}
              </SelectField>
            </div>
            <TextField
              label="What happened to it"
              name={`outcome-${key}`}
              placeholder="Sold, or thrown away"
              defaultValue={value?.outcome}
            />
            <Button variant="ghost" className="px-0" onClick={() => byProducts.remove(key)}>
              Remove by-product
            </Button>
          </fieldset>
        ))}
        <div className="flex flex-wrap gap-3">
          {lots.length > 0 && (
            <Button variant="outline" onClick={materials.add}>
              Add material
            </Button>
          )}
          <Button variant="outline" onClick={byProducts.add}>
            Add by-product
          </Button>
        </div>
        {hasEarlier && <TextAreaField label="Reason" name="reason" error={form.errors.reason} />}
        {form.formError && <Notice kind="error">{form.formError}</Notice>}
        <DialogButtons onClose={onClose}>
          <Button type="submit" disabled={form.isSubmitting}>
            Save
          </Button>
        </DialogButtons>
      </form>
    </Dialog>
  );
}
