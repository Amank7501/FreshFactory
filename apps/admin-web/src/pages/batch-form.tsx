import {
  batchSchema,
  businessDate,
  correctBatchSchema,
  createBatchSchema,
  formatDate,
  minutesToTime,
  parseDecimal,
  timeToMinutes,
  usableMilkSchema,
  type Batch,
  type QualitySettings,
  type UsableMilk,
} from '@freshfactory/contracts';
import {
  apiGet,
  apiSend,
  Button,
  LoadError,
  Loading,
  Notice,
  SelectField,
  TextAreaField,
  TextField,
  useForm,
} from '@freshfactory/ui';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { asDecimal, largeUnits, useBatch, useQualitySettings, wholeOrNull } from '../batches.js';
import { litres, minuteNow, useRefreshMilk } from '../milk.js';
import { decimalOrNull } from '../numbers.js';

type Milk = UsableMilk['items'][number];
const MILK = 'milk:';

const useUsableMilk = () =>
  useQuery({
    queryKey: ['batches', 'usable-milk'],
    queryFn: ({ signal }) => apiGet('/admin/batches/usable-milk', usableMilkSchema, signal),
  });

const prepare = (values: Record<string, unknown>, places: number) => ({
  ...values,
  minute: timeToMinutes(String(values.minute)),
  heatTemperature: decimalOrNull(values.heatTemperature, 1),
  holdSeconds: wholeOrNull(values.holdSeconds),
  coolTemperature: decimalOrNull(values.coolTemperature, 1),
  output: decimalOrNull(values.output, places),
  milk: Object.entries(values).flatMap(([name, value]) =>
    name.startsWith(MILK) && String(value).trim() !== ''
      ? [{ collectionId: name.slice(MILK.length), quantityMl: parseDecimal(String(value), 3) }]
      : [],
  ),
});

export function NewBatchPage() {
  const settings = useQualitySettings();
  const milk = useUsableMilk();
  if (settings.isPending || milk.isPending) return <Loading />;
  if (settings.isError) {
    return <LoadError error={settings.error} onRetry={() => void settings.refetch()} />;
  }
  if (milk.isError) return <LoadError error={milk.error} onRetry={() => void milk.refetch()} />;
  const hasProcessor = settings.data.processors.some((processor) => processor.active);
  return (
    <>
      <Link to="/batches" className="text-sm font-semibold text-primary underline">
        All batches
      </Link>
      <h1 className="mt-3 text-2xl font-bold">Record a batch</h1>
      {!hasProcessor && (
        <p className="mt-4">An Owner/Admin must add a processor in Quality settings first.</p>
      )}
      {hasProcessor && milk.data.items.length === 0 && (
        <p className="mt-4">
          There is no accepted milk left to use. Milk must be{' '}
          <Link to="/collections" className="font-semibold text-primary underline">
            recorded and accepted
          </Link>{' '}
          first.
        </p>
      )}
      {hasProcessor && milk.data.items.length > 0 && (
        <NewForm settings={settings.data} milk={milk.data.items} />
      )}
    </>
  );
}

function NewForm({ settings, milk }: { settings: QualitySettings; milk: Milk[] }) {
  const navigate = useNavigate();
  const refresh = useRefreshMilk();
  const [requestKey] = useState(() => crypto.randomUUID());
  const [productId, setProductId] = useState('');
  const unit = settings.products.find(({ id }) => id === productId)?.unit ?? 'ML';
  const form = useForm(
    createBatchSchema,
    async (values) => {
      const { id } = batchSchema.parse(await apiSend('POST', '/admin/batches', values));
      await refresh();
      await navigate(`/batches/${id}`, { replace: true });
    },
    (values) => ({ ...prepare(values, largeUnits[unit].places), requestKey }),
  );
  return (
    <form {...form.formProps} className="mt-6 max-w-xl space-y-5">
      <SelectField
        label="Product"
        name="productId"
        value={productId}
        error={form.errors.productId}
        onChange={(event) => setProductId(event.target.value)}
      >
        <option value="">Choose</option>
        {settings.products.map(({ id, name }) => (
          <option key={id} value={id}>
            {name}
          </option>
        ))}
      </SelectField>
      <Fields errors={form.errors} settings={settings} milk={milk} unit={unit} />
      {form.formError && <Notice kind="error">{form.formError}</Notice>}
      <Button type="submit" className="w-full sm:w-auto" disabled={form.isSubmitting}>
        {form.isSubmitting ? 'Saving' : 'Save batch'}
      </Button>
    </form>
  );
}

export function CorrectBatchPage() {
  const { id = '' } = useParams();
  const batch = useBatch(id);
  const settings = useQualitySettings();
  const milk = useUsableMilk();
  for (const query of [batch, settings, milk]) {
    if (query.isError)
      return <LoadError error={query.error} onRetry={() => void query.refetch()} />;
  }
  if (!batch.data || !settings.data || !milk.data) return <Loading />;
  return <CorrectForm batch={batch.data} settings={settings.data} milk={milk.data.items} />;
}

function CorrectForm({
  batch,
  settings,
  milk,
}: {
  batch: Batch;
  settings: QualitySettings;
  milk: Milk[];
}) {
  // A refresh in the background must not make an old form look up to date.
  const [seen] = useState(batch);
  const path = `/batches/${seen.id}`;
  const navigate = useNavigate();
  const refresh = useRefreshMilk();
  const { unit } = seen.product;
  const form = useForm(
    correctBatchSchema,
    async (values) => {
      await apiSend('PUT', `/admin${path}`, values);
      await refresh();
      await navigate(path, { replace: true });
    },
    (values) => ({
      ...prepare(values, largeUnits[unit].places),
      productId: seen.product.id,
      version: seen.version,
    }),
  );
  return (
    <>
      <h1 className="text-2xl font-bold">Correct {seen.number}</h1>
      <p className="text-muted-foreground">
        {seen.product.name}. Released packs go on hold until someone decides again.
      </p>
      <form {...form.formProps} className="mt-6 max-w-xl space-y-5">
        <Fields errors={form.errors} settings={settings} milk={milk} unit={unit} batch={seen} />
        <TextAreaField
          label="Reason"
          name="reason"
          hint="Not needed when you only fill in missing values."
          error={form.errors.reason}
        />
        {form.formError && <Notice kind="error">{form.formError}</Notice>}
        <div className="flex items-center gap-4">
          <Button type="submit" disabled={form.isSubmitting}>
            Save correction
          </Button>
          <Link to={path} className="text-sm font-semibold text-primary underline">
            Cancel
          </Link>
        </div>
      </form>
    </>
  );
}

function Fields({
  errors,
  settings,
  milk,
  unit,
  batch,
}: {
  errors: Record<string, string>;
  settings: QualitySettings;
  milk: Milk[];
  unit: Batch['product']['unit'];
  batch?: Batch;
}) {
  const [now] = useState(() => ({ date: businessDate(new Date()), minute: minuteNow() }));
  const used = batch?.milk ?? [];
  const choices = [
    ...used.map(({ collectionId, availableMl, ...m }) => ({
      ...m,
      id: collectionId,
      leftMl: Math.max(0, availableMl),
    })),
    ...milk.filter(({ id }) => !used.some((m) => m.collectionId === id)),
  ];
  const processors = settings.processors.filter(
    ({ id, active }) => active || id === batch?.processorId,
  );
  const { name, places } = largeUnits[unit];
  return (
    <>
      <fieldset>
        <legend className="font-medium">Milk used, in litres</legend>
        <p className="text-sm text-muted-foreground">
          Only accepted milk is listed. Leave milk empty if it was not used.
        </p>
        <ul className="mt-2 divide-y divide-border border-y border-border">
          {choices.map(({ id, number, farmerName, date, leftMl }) => (
            <li key={id} className="flex items-center justify-between gap-4 py-2">
              <span className="text-sm">
                <span className="font-medium">{number}</span>, {farmerName}
                <span className="block text-muted-foreground">
                  {formatDate(date)}, up to {litres(leftMl)}
                </span>
              </span>
              <input
                aria-label={`Litres from ${number}`}
                name={`${MILK}${id}`}
                inputMode="decimal"
                defaultValue={asDecimal(used.find((m) => m.collectionId === id)?.quantityMl, 3)}
                className="h-11 w-24 rounded-lg border border-input bg-card px-3 text-right"
              />
            </li>
          ))}
        </ul>
      </fieldset>
      <SelectField
        label="Processor"
        name="processorId"
        defaultValue={batch?.processorId ?? (processors.length === 1 ? processors[0]!.id : '')}
        error={errors.processorId}
      >
        <option value="">Choose</option>
        {processors.map((processor) => (
          <option key={processor.id} value={processor.id}>
            {processor.name}
          </option>
        ))}
      </SelectField>
      <TextField
        label="Responsible person"
        name="operator"
        defaultValue={batch?.operator}
        error={errors.operator}
      />
      <TextField
        label="Processor's reference"
        name="reference"
        defaultValue={batch?.reference}
        hint="Optional. Their own batch number."
        error={errors.reference}
      />
      <div className="grid grid-cols-2 gap-4">
        <TextField
          label="Processed on"
          name="date"
          type="date"
          defaultValue={batch?.date ?? now.date}
          error={errors.date}
        />
        <TextField
          label="Time"
          name="minute"
          type="time"
          defaultValue={minutesToTime(batch?.minute ?? now.minute)}
          error={errors.minute}
        />
      </div>
      <div className="grid items-end gap-4 sm:grid-cols-3">
        <TextField
          label="Heated to °C"
          name="heatTemperature"
          inputMode="decimal"
          defaultValue={asDecimal(batch?.heatTemperature, 1)}
          error={errors.heatTemperature}
        />
        <TextField
          label="For seconds"
          name="holdSeconds"
          inputMode="numeric"
          defaultValue={batch?.holdSeconds ?? ''}
          error={errors.holdSeconds}
        />
        <TextField
          label="Cooled to °C"
          name="coolTemperature"
          inputMode="decimal"
          defaultValue={asDecimal(batch?.coolTemperature, 1)}
          error={errors.coolTemperature}
        />
      </div>
      <TextField
        label={`Produced, in ${name}`}
        name="output"
        inputMode="decimal"
        defaultValue={asDecimal(batch?.output, places)}
        hint="Leave empty what you do not know yet. It is needed before release."
        error={errors.output}
      />
      <TextAreaField
        label="Notes"
        name="notes"
        rows={2}
        defaultValue={batch?.notes}
        hint="Optional."
        error={errors.notes}
      />
    </>
  );
}
