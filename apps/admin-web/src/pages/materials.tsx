import {
  businessDate,
  formatFullDate,
  formatQuantity,
  hasPermission,
  materialInputSchema,
  parseDecimal,
  productUnitLabels,
  productUnits,
  receiveMaterialSchema,
  recipeInputSchema,
  recipesSchema,
  updateMaterialSchema,
  type Material,
  type ProductUnit,
  type Recipes,
} from '@freshfactory/contracts';
import {
  apiGet,
  apiSend,
  Button,
  CheckboxField,
  Dialog,
  LoadError,
  Loading,
  Notice,
  SelectField,
  TextField,
  useForm,
} from '@freshfactory/ui';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { asDecimal, largeUnits } from '../batches.js';
import { DialogButtons } from '../dialog-buttons.js';
import { useRefreshMilk } from '../milk.js';
import { Section } from '../section.js';
import { useStaff } from '../session.js';
import { StockButtons, StockHeading, useMaterials, usePackStock } from '../stock.js';
import { PlaceField } from './stock.js';

type Product = Recipes['products'][number];
type Open =
  | { what: 'new' }
  | { what: 'change' | 'receive'; material: Material }
  | { what: 'recipe'; product: Product };

const smallUnits: Record<ProductUnit, string> = { ML: 'ml', G: 'g', PIECE: 'pieces' };
const measures: Record<ProductUnit, string> = { ML: 'litre', G: 'kilogram', PIECE: 'piece' };

export function MaterialsPage() {
  const { role } = useStaff();
  const materials = useMaterials();
  const recipes = useQuery({
    queryKey: ['batches', 'stock', 'recipes'],
    queryFn: ({ signal }) => apiGet('/admin/recipes', recipesSchema, signal),
  });
  const [open, setOpen] = useState<Open | null>(null);
  for (const query of [materials, recipes]) {
    if (query.isError) {
      return <LoadError error={query.error} onRetry={() => void query.refetch()} />;
    }
  }
  if (!materials.data || !recipes.data) return <Loading />;
  const canManage = hasPermission(role, 'stock.manage');
  const { items } = materials.data;
  const close = () => setOpen(null);
  return (
    <>
      <StockHeading current="/stock/materials" />
      <p className="mt-4 max-w-2xl text-muted-foreground">
        Anything other than milk, such as sugar, cultures, bottles and labels. Leave this empty if
        you do not want to count them.
      </p>
      <div className="mt-8 max-w-3xl space-y-10">
        <Section title="Materials">
          {items.length === 0 && <p className="text-muted-foreground">No materials yet.</p>}
          <ul className="space-y-4">
            {items.map((material) => (
              <li key={material.id} className="rounded-lg border border-border p-4">
                <MaterialCard
                  material={material}
                  canManage={canManage}
                  canReceive={hasPermission(role, 'batches.record')}
                  onOpen={setOpen}
                />
              </li>
            ))}
          </ul>
          {canManage && (
            <Button className="mt-4" onClick={() => setOpen({ what: 'new' })}>
              Add material
            </Button>
          )}
        </Section>
        {items.length > 0 && (
          <Section title="Recipes">
            <p className="text-sm text-muted-foreground">
              Used to plan materials. The milk for each product is set on the product page.
            </p>
            <ul className="mt-2 divide-y divide-border">
              {recipes.data.products.map((product) => (
                <li key={product.id} className="flex items-start justify-between gap-4 py-3">
                  <div>
                    <p className="font-medium">{product.name}</p>
                    {product.lines.length === 0 && (
                      <p className="text-sm text-muted-foreground">No other materials</p>
                    )}
                    {product.lines.map((line) => (
                      <p key={`${line.packId} ${line.materialId}`} className="text-sm">
                        {line.quantity / 1000} {smallUnits[line.materialUnit]} of{' '}
                        {line.materialName} for each {partName(product, line.packId)}
                      </p>
                    ))}
                  </div>
                  {canManage && (
                    <Button
                      variant="outline"
                      aria-label={`Change recipe of ${product.name}`}
                      onClick={() => setOpen({ what: 'recipe', product })}
                    >
                      Change
                    </Button>
                  )}
                </li>
              ))}
            </ul>
          </Section>
        )}
      </div>
      {open?.what === 'new' && <NewDialog onClose={close} />}
      {open?.what === 'change' && <ChangeDialog material={open.material} onClose={close} />}
      {open?.what === 'receive' && <ReceiveDialog material={open.material} onClose={close} />}
      {open?.what === 'recipe' && (
        <RecipeDialog product={open.product} materials={items} onClose={close} />
      )}
    </>
  );
}

const partName = ({ unit, packs }: Product, packId: string | null) => {
  if (packId === null) return measures[unit];
  const pack = packs.find(({ id }) => id === packId);
  return pack ? `pack of ${formatQuantity(pack.size, unit)}` : 'pack of a hidden size';
};

function MaterialCard({
  material,
  canManage,
  canReceive,
  onOpen,
}: {
  material: Material;
  canManage: boolean;
  canReceive: boolean;
  onOpen: (open: Open) => void;
}) {
  const { name, unit, left, isLow, warnBelow, active, lots } = material;
  return (
    <>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="font-semibold">
            {name}
            {!active && ' (not in use)'}
          </h3>
          <p className={isLow ? 'font-medium text-destructive' : undefined}>
            {formatQuantity(left, unit)} left
            {isLow && `, less than ${formatQuantity(warnBelow, unit)}`}
          </p>
        </div>
        <div className="flex gap-3">
          {canReceive && active && (
            <Button
              variant="outline"
              aria-label={`Receive ${name}`}
              onClick={() => onOpen({ what: 'receive', material })}
            >
              Receive
            </Button>
          )}
          {canManage && (
            <Button
              variant="outline"
              aria-label={`Change ${name}`}
              onClick={() => onOpen({ what: 'change', material })}
            >
              Change
            </Button>
          )}
        </div>
      </div>
      <ul className="mt-2 divide-y divide-border">
        {lots.map((lot) => (
          <li key={lot.id} className="flex flex-wrap items-center justify-between gap-x-4 py-2">
            <div className="text-sm">
              <p>
                <span className="font-medium">{lot.number}</span>: {formatQuantity(lot.left, unit)}{' '}
                of {formatQuantity(lot.quantity, unit)} left
                {lot.placeName && `, ${lot.placeName}`}
              </p>
              <p className="text-muted-foreground">
                From {lot.supplier}
                {lot.supplierLot && `, lot ${lot.supplierLot}`}, {formatFullDate(lot.receivedOn)}
              </p>
              {lot.useBy && (
                <p className={lot.isExpired ? 'text-destructive' : undefined}>
                  {lot.isExpired ? 'Expired' : 'Use by'} {formatFullDate(lot.useBy)}
                </p>
              )}
            </div>
            <StockButtons source="MATERIAL" unit={unit} {...lot} />
          </li>
        ))}
      </ul>
    </>
  );
}

function NewDialog({ onClose }: { onClose: () => void }) {
  const refresh = useRefreshMilk();
  const [unit, setUnit] = useState<ProductUnit>('G');
  const form = useForm(
    materialInputSchema,
    async (values) => {
      await apiSend('POST', '/admin/materials', values);
      await refresh();
      onClose();
    },
    (values) => ({
      ...values,
      warnBelow: parseDecimal(String(values.warnBelow || '0'), largeUnits[unit].places),
      active: true,
    }),
  );
  return (
    <Dialog title="Add material" onClose={onClose}>
      <form {...form.formProps} className="space-y-5">
        <TextField label="Name" name="name" error={form.errors.name} />
        <SelectField
          label="Measured in"
          name="unit"
          value={unit}
          hint="It cannot change later."
          onChange={(event) => setUnit(event.target.value as ProductUnit)}
        >
          {productUnits.map((value) => (
            <option key={value} value={value}>
              {productUnitLabels[value]}
            </option>
          ))}
        </SelectField>
        <WarnField unit={unit} error={form.errors.warnBelow} />
        {form.formError && <Notice kind="error">{form.formError}</Notice>}
        <DialogButtons onClose={onClose}>
          <Button type="submit" disabled={form.isSubmitting}>
            Save material
          </Button>
        </DialogButtons>
      </form>
    </Dialog>
  );
}

function WarnField({ unit, value, error }: { unit: ProductUnit; value?: number; error?: string }) {
  const { name, places } = largeUnits[unit];
  return (
    <TextField
      label={`Warn below, in ${name}`}
      name="warnBelow"
      inputMode="decimal"
      defaultValue={value ? asDecimal(value, places) : ''}
      hint="Leave empty for no warning."
      error={error}
    />
  );
}

function ChangeDialog({ material, onClose }: { material: Material; onClose: () => void }) {
  const refresh = useRefreshMilk();
  const { id, name, unit, warnBelow, active } = material;
  const form = useForm(
    updateMaterialSchema,
    async (values) => {
      await apiSend('PUT', `/admin/materials/${id}`, values);
      await refresh();
      onClose();
    },
    (values) => ({
      ...values,
      warnBelow: parseDecimal(String(values.warnBelow || '0'), largeUnits[unit].places),
      active: values.active === 'on',
    }),
  );
  return (
    <Dialog title={`Change ${name}`} onClose={onClose}>
      <form {...form.formProps} className="space-y-5">
        <TextField label="Name" name="name" defaultValue={name} error={form.errors.name} />
        <WarnField unit={unit} value={warnBelow} error={form.errors.warnBelow} />
        <CheckboxField label="In use" name="active" defaultChecked={active} />
        {form.formError && <Notice kind="error">{form.formError}</Notice>}
        <DialogButtons onClose={onClose}>
          <Button type="submit" disabled={form.isSubmitting}>
            Save material
          </Button>
        </DialogButtons>
      </form>
    </Dialog>
  );
}

function ReceiveDialog({ material, onClose }: { material: Material; onClose: () => void }) {
  const refresh = useRefreshMilk();
  const places = usePackStock().data?.places ?? [];
  const [requestKey] = useState(() => crypto.randomUUID());
  const unit = largeUnits[material.unit];
  const form = useForm(
    receiveMaterialSchema,
    async (values) => {
      await apiSend('POST', `/admin/materials/${material.id}/lots`, values);
      await refresh();
      onClose();
    },
    (values) => ({
      ...values,
      requestKey,
      quantity: parseDecimal(String(values.quantity), unit.places),
      useBy: values.useBy || null,
      placeId: values.placeId || null,
    }),
  );
  return (
    <Dialog title={`Receive ${material.name}`} onClose={onClose}>
      <form {...form.formProps} className="space-y-5">
        <TextField
          label={`Amount in ${unit.name}`}
          name="quantity"
          inputMode="decimal"
          error={form.errors.quantity}
        />
        <TextField label="Supplier" name="supplier" error={form.errors.supplier} />
        <TextField
          label="Supplier's lot number"
          name="supplierLot"
          hint="Optional. It helps when a supplier reports a problem."
          error={form.errors.supplierLot}
        />
        <TextField
          label="Received on"
          name="receivedOn"
          type="date"
          defaultValue={businessDate(new Date())}
          error={form.errors.receivedOn}
        />
        <TextField
          label="Use by"
          name="useBy"
          type="date"
          hint="Optional."
          error={form.errors.useBy}
        />
        {places.length > 0 && <PlaceField places={places} />}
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

function RecipeDialog({
  product,
  materials,
  onClose,
}: {
  product: Product;
  materials: Material[];
  onClose: () => void;
}) {
  const refresh = useRefreshMilk();
  const [rows, setRows] = useState(() =>
    product.lines.map((line, key) => ({
      key,
      line: line as (typeof product.lines)[number] | null,
    })),
  );
  const form = useForm(
    recipeInputSchema,
    async (values) => {
      await apiSend('PUT', `/admin/recipes/${product.id}`, values);
      await refresh();
      onClose();
    },
    (values) => ({
      lines: rows.map(({ key }) => ({
        materialId: values[`material-${key}`],
        packId: values[`pack-${key}`] || null,
        quantity: parseDecimal(String(values[`quantity-${key}`]), 3),
      })),
    }),
  );
  return (
    <Dialog title={`Recipe of ${product.name}`} onClose={onClose}>
      <form {...form.formProps} className="space-y-5">
        {rows.length === 0 && <p>No other materials than milk.</p>}
        {rows.map(({ key, line }) => (
          <fieldset key={key} className="space-y-3 rounded-lg border border-border p-3">
            <legend className="sr-only">Material</legend>
            <SelectField
              label="Material"
              name={`material-${key}`}
              defaultValue={line?.materialId ?? ''}
            >
              <option value="">Choose</option>
              {materials
                .filter(({ id, active }) => active || id === line?.materialId)
                .map(({ id, name, unit }) => (
                  <option key={id} value={id}>
                    {name}, in {smallUnits[unit]}
                  </option>
                ))}
            </SelectField>
            <div className="grid grid-cols-2 gap-3">
              <TextField
                label="Amount"
                name={`quantity-${key}`}
                inputMode="decimal"
                defaultValue={asDecimal(line?.quantity, 3)}
              />
              <SelectField label="For each" name={`pack-${key}`} defaultValue={line?.packId ?? ''}>
                <option value="">{measures[product.unit]}</option>
                {product.packs.map(({ id }) => (
                  <option key={id} value={id}>
                    {partName(product, id)}
                  </option>
                ))}
              </SelectField>
            </div>
            <Button
              variant="ghost"
              className="px-0"
              onClick={() => setRows(rows.filter((row) => row.key !== key))}
            >
              Remove
            </Button>
          </fieldset>
        ))}
        <Button
          variant="outline"
          onClick={() => setRows([...rows, { key: (rows.at(-1)?.key ?? -1) + 1, line: null }])}
        >
          Add a line
        </Button>
        {form.formError && <Notice kind="error">{form.formError}</Notice>}
        <DialogButtons onClose={onClose}>
          <Button type="submit" disabled={form.isSubmitting}>
            Save recipe
          </Button>
        </DialogButtons>
      </form>
    </Dialog>
  );
}
