import {
  addDays,
  batchEventLabels,
  businessDate,
  collectionStatusLabels,
  correctPackSchema,
  createPackSchema,
  decidePackSchema,
  formatFullDate,
  formatInstant,
  formatMinutes,
  formatQuantity,
  formatTemperature,
  hasPermission,
  holdPackSchema,
  packStatusLabels,
  type Batch,
  type BatchPack,
} from '@freshfactory/contracts';
import {
  apiSend,
  Button,
  buttonVariants,
  Dialog,
  LoadError,
  Loading,
  Notice,
  SelectField,
  TextAreaField,
  TextField,
  useForm,
} from '@freshfactory/ui';
import { useState } from 'react';
import { Link, useParams } from 'react-router';
import { batchFieldLabels, showBatchField, useBatch, useQualitySettings } from '../batches.js';
import { Facts } from '../data-table.js';
import { BatchInputs } from '../batch-inputs.js';
import { DialogButtons } from '../dialog-buttons.js';
import { litres, milkFieldLabels, reading, showMilkField, useRefreshMilk } from '../milk.js';
import { toNumber } from '../numbers.js';
import { RecallLinks, Results } from '../quality-results.js';
import { RecallButton } from '../recall-button.js';
import { Section } from '../section.js';
import { useStaff } from '../session.js';

type Decision = 'RELEASED' | 'HELD' | 'REJECTED';
type Open = { pack: BatchPack; what: Decision | 'CORRECT' } | 'ADD' | null;

export function BatchPage() {
  const { id = '' } = useParams();
  const { role } = useStaff();
  const [open, setOpen] = useState<Open>(null);
  const query = useBatch(id);
  if (query.isPending) return <Loading />;
  if (query.isError) return <LoadError error={query.error} onRetry={() => void query.refetch()} />;

  const batch = query.data;
  const { product } = batch;
  const canRecord = hasPermission(role, 'batches.record');
  const canRelease =
    hasPermission(role, 'batches.release') && (!batch.needsOwner || role === 'OWNER_ADMIN');
  const close = () => setOpen(null);
  return (
    <>
      <Link to="/batches" className="text-sm font-semibold text-primary underline">
        All batches
      </Link>
      <div className="mt-3 flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold">
            {product.name}, {batch.number}
          </h1>
          <p className="text-muted-foreground">
            {formatFullDate(batch.date)}, {batch.processorName}
          </p>
          <RecallLinks recalls={batch.recalls} />
        </div>
        {canRecord && (
          <div className="flex flex-wrap gap-3">
            <Link to={`/batches/${id}/correct`} className={buttonVariants({ variant: 'outline' })}>
              Correct or complete
            </Link>
            <RecallButton source="BATCH" id={id} number={batch.number} />
          </div>
        )}
      </div>
      {batch.needsOwner && (
        <div className="mt-5 max-w-3xl">
          <Notice>
            A test of this batch failed, so only an Owner/Admin can release its packs.
          </Notice>
        </div>
      )}

      <div className="mt-8">
        <Section title="Packs">
          {batch.packs.length === 0 && <p className="text-muted-foreground">No packs yet.</p>}
          <ul className="space-y-4">
            {batch.packs.map((pack) => (
              <li key={pack.id} className="rounded-lg border border-border p-4">
                <Pack pack={pack} unit={product.unit} />
                {pack.status !== 'RECALLED' && (
                  <div className="mt-4 flex flex-wrap gap-3">
                    {canRelease &&
                      pack.status !== 'RELEASED' &&
                      pack.checks.every((check) => check.problems.length === 0) && (
                        <Button onClick={() => setOpen({ pack, what: 'RELEASED' })}>Release</Button>
                      )}
                    {canRecord && pack.status !== 'HELD' && (
                      <Button variant="outline" onClick={() => setOpen({ pack, what: 'HELD' })}>
                        Put on hold
                      </Button>
                    )}
                    {canRecord && pack.status !== 'REJECTED' && (
                      <Button variant="outline" onClick={() => setOpen({ pack, what: 'CORRECT' })}>
                        Correct
                      </Button>
                    )}
                    {hasPermission(role, 'batches.release') && pack.status !== 'REJECTED' && (
                      <Button
                        variant="destructive"
                        onClick={() => setOpen({ pack, what: 'REJECTED' })}
                      >
                        Reject
                      </Button>
                    )}
                    {canRecord && <RecallButton source="PACKS" id={pack.id} number={pack.number} />}
                  </div>
                )}
              </li>
            ))}
          </ul>
          {canRecord &&
            (batch.output === null ? (
              <p className="mt-3 text-sm text-muted-foreground">
                Enter how much the batch produced before you add packs.
              </p>
            ) : (
              <Button variant="outline" className="mt-4" onClick={() => setOpen('ADD')}>
                Add packs
              </Button>
            ))}
        </Section>
      </div>

      <div className="mt-10 grid gap-10 lg:grid-cols-2">
        <Section title="Milk used">
          <ul className="divide-y divide-border border-y border-border">
            {batch.milk.map((milk) => (
              <li key={milk.collectionId} className="flex justify-between gap-4 py-2">
                <span>
                  <Link
                    to={`/collections/${milk.collectionId}`}
                    className="font-semibold text-primary underline"
                  >
                    {milk.number}
                  </Link>
                  , {milk.farmerName}
                  {milk.status !== 'ACCEPTED' && (
                    <strong className="block text-destructive">
                      {collectionStatusLabels[milk.status]}
                    </strong>
                  )}
                </span>
                <span className="tabular-nums">{litres(milk.quantityMl)}</span>
              </li>
            ))}
          </ul>
        </Section>
        <Section title="Processing">
          <Facts
            items={[
              ['Time', formatMinutes(batch.minute)],
              ['Heated to', reading(batch.heatTemperature, formatTemperature)],
              ['For', reading(batch.holdSeconds, (seconds) => `${seconds} seconds`)],
              ['Cooled to', reading(batch.coolTemperature, formatTemperature)],
              ['Produced', reading(batch.output, (output) => formatQuantity(output, product.unit))],
              [
                'Not packed yet',
                reading(batch.notPacked, (left) => formatQuantity(left, product.unit)),
              ],
              ['Responsible person', batch.operator],
              ["Processor's reference", batch.reference || 'Not given'],
              ...(batch.notes ? ([['Notes', batch.notes]] as [string, string][]) : []),
            ]}
          />
        </Section>
        <BatchInputs batch={batch} canRecord={canRecord} />
        <Section title="Tests">
          <Results
            path={`/admin/batches/${id}/results`}
            tests={batch.tests}
            results={batch.results}
          />
        </Section>
        <Section title="History">
          <History batch={batch} />
        </Section>
      </div>
      {open === 'ADD' && <PackDialog batch={batch} onClose={close} />}
      {open && open !== 'ADD' && open.what === 'CORRECT' && (
        <CorrectPackDialog pack={open.pack} onClose={close} />
      )}
      {open && open !== 'ADD' && open.what !== 'CORRECT' && (
        <DecisionDialog pack={open.pack} decision={open.what} unit={product.unit} onClose={close} />
      )}
    </>
  );
}

function Pack({ pack, unit }: { pack: BatchPack; unit: Batch['product']['unit'] }) {
  const isGood = pack.status === 'WAITING' || pack.status === 'RELEASED';
  const isClosed = pack.status === 'REJECTED' || pack.status === 'RECALLED';
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <div>
        <h3 className="font-semibold">
          {pack.packs} x {formatQuantity(pack.size, unit)}
        </h3>
        <p className={isGood ? 'font-medium' : 'font-medium text-destructive'}>
          {packStatusLabels[pack.status]}
        </p>
        <p className="mt-1 text-sm">
          {pack.number}
          {pack.code !== pack.number && `, code ${pack.code}`}
          {pack.packagingLot && `, packaging lot ${pack.packagingLot}`}
        </p>
        <p className="text-sm">
          Packed {formatFullDate(pack.packedOn)}, use by{' '}
          {pack.useBy ? formatFullDate(pack.useBy) : 'not known'}
        </p>
        <p className="text-sm">
          {pack.linked} of {pack.packs} in orders
          {pack.removed > 0 && `, ${pack.removed} written off`}
        </p>
      </div>
      {!isClosed && (
        <ul className="text-sm" aria-label="Release checks">
          {pack.checks.map(({ name, problems }) => (
            <li key={name} className={problems.length > 0 ? 'text-destructive' : undefined}>
              <span aria-hidden="true">{problems.length > 0 ? '✗' : '✓'}</span> {name}
              {problems.length > 0 ? `: ${problems.join(' ')}` : ' in order'}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

const show = (key: string, value: unknown): string => {
  if (value === null || value === undefined || value === '') return 'none';
  if (Array.isArray(value)) return value.join(', ') || 'none';
  return showMilkField(key, value) ?? showBatchField(key, value) ?? String(value);
};
/** Written for people elsewhere on the page, or only useful as a stored copy. */
const HIDDEN = ['tests', 'size'];

function History({ batch }: { batch: Batch }) {
  return (
    <ol className="divide-y divide-border border-y border-border">
      {batch.events.map((event) => (
        <li key={event.id} className="py-2">
          <p>
            <span className="font-medium">{batchEventLabels[event.type]}</span>
            {event.packNumber && ` (${event.packNumber})`} by {event.by}
          </p>
          {event.type === 'RELEASED' && event.after && (
            <p className="text-sm text-muted-foreground">Checked against these limits:</p>
          )}
          {Object.entries(event.after ?? {})
            .filter(([key]) => !HIDDEN.includes(key))
            .map(([key, value]) => (
              <p key={key} className="text-sm">
                {batchFieldLabels[key] ?? milkFieldLabels[key] ?? key}:{' '}
                {event.before && `${showOutput(batch, key, event.before[key])} to `}
                {showOutput(batch, key, value)}
              </p>
            ))}
          {event.reason && <p className="text-sm">Reason: {event.reason}</p>}
          <p className="text-sm text-muted-foreground">{formatInstant(event.at)}</p>
        </li>
      ))}
    </ol>
  );
}
const showOutput = (batch: Batch, key: string, value: unknown) =>
  key === 'output' && typeof value === 'number'
    ? formatQuantity(value, batch.product.unit)
    : show(key, value);

// ---- Dialogs ----

function PackDialog({ batch, onClose }: { batch: Batch; onClose: () => void }) {
  const refresh = useRefreshMilk();
  const settings = useQualitySettings();
  const [requestKey] = useState(() => crypto.randomUUID());
  const product = settings.data?.products.find(({ id }) => id === batch.product.id);
  const form = useForm(
    createPackSchema,
    async (values) => {
      await apiSend('POST', `/admin/batches/${batch.id}/packs`, values);
      await refresh();
      onClose();
    },
    (values) => ({
      ...values,
      requestKey,
      packs: toNumber(values.packs),
      useBy: values.useBy || null,
    }),
  );
  const today = businessDate(new Date());
  return (
    <Dialog title="Add packs" onClose={onClose}>
      <form {...form.formProps} className="space-y-5">
        <SelectField label="Pack size" name="packId" error={form.errors.packId}>
          {product?.packs.map(({ id, size, sku }) => (
            <option key={id} value={id}>
              {formatQuantity(size, batch.product.unit)}, {sku}
            </option>
          ))}
        </SelectField>
        <PackFields
          errors={form.errors}
          useByHint={
            product?.rule
              ? `Leave empty for ${product.rule.shelfLifeDays} days after packing. An earlier date needs a reason.`
              : 'An Owner/Admin has not set the shelf life yet.'
          }
          pack={{ packs: '', packedOn: today, useBy: null, code: '', packagingLot: '' }}
        />
        <TextAreaField
          label="Reason"
          name="reason"
          rows={2}
          hint="Only for an earlier use-by date."
          error={form.errors.reason}
        />
        {form.formError && <Notice kind="error">{form.formError}</Notice>}
        <DialogButtons onClose={onClose}>
          <Button type="submit" disabled={form.isSubmitting || !product}>
            Save packs
          </Button>
        </DialogButtons>
      </form>
    </Dialog>
  );
}

function CorrectPackDialog({ pack, onClose }: { pack: BatchPack; onClose: () => void }) {
  const refresh = useRefreshMilk();
  const [seen] = useState(pack);
  const form = useForm(
    correctPackSchema,
    async (values) => {
      await apiSend('PUT', `/admin/pack-batches/${seen.id}`, values);
      await refresh();
      onClose();
    },
    (values) => ({
      ...values,
      packs: toNumber(values.packs),
      useBy: values.useBy || null,
      version: seen.version,
    }),
  );
  return (
    <Dialog title={`Correct ${seen.number}`} onClose={onClose}>
      <form {...form.formProps} className="space-y-5">
        {seen.status === 'RELEASED' && (
          <p>These packs go on hold until someone decides about them again.</p>
        )}
        <PackFields
          errors={form.errors}
          useByHint="Leave empty for the usual shelf life."
          pack={seen}
        />
        <TextAreaField label="Reason" name="reason" error={form.errors.reason} />
        {form.formError && <Notice kind="error">{form.formError}</Notice>}
        <DialogButtons onClose={onClose}>
          <Button type="submit" disabled={form.isSubmitting}>
            Save correction
          </Button>
        </DialogButtons>
      </form>
    </Dialog>
  );
}

function PackFields({
  errors,
  pack,
  useByHint,
}: {
  errors: Record<string, string>;
  pack: Pick<BatchPack, 'packedOn' | 'useBy' | 'code' | 'packagingLot'> & { packs: number | '' };
  useByHint: string;
}) {
  return (
    <>
      <TextField
        label="Number of packs"
        name="packs"
        type="number"
        min={1}
        defaultValue={pack.packs}
        error={errors.packs}
      />
      <TextField
        label="Packed on"
        name="packedOn"
        type="date"
        defaultValue={pack.packedOn}
        error={errors.packedOn}
      />
      <TextField
        label="Use by"
        name="useBy"
        type="date"
        min={pack.packedOn}
        max={addDays(pack.packedOn, 1000)}
        defaultValue={pack.useBy ?? ''}
        hint={useByHint}
        error={errors.useBy}
      />
      <TextField
        label="Code on the pack"
        name="code"
        defaultValue={pack.code}
        hint="As printed. Leave empty to use the app's number."
        error={errors.code}
      />
      <TextField
        label="Packaging material lot"
        name="packagingLot"
        defaultValue={pack.packagingLot}
        hint="Optional."
        error={errors.packagingLot}
      />
    </>
  );
}

const decisions: Record<Decision, { title: string; button: string; effect: string }> = {
  RELEASED: {
    title: 'Release these packs?',
    button: 'Release',
    effect: 'They can then go into orders.',
  },
  HELD: {
    title: 'Put these packs on hold?',
    button: 'Put on hold',
    effect: 'They cannot go into orders until they are released.',
  },
  REJECTED: { title: 'Reject these packs?', button: 'Reject', effect: 'They cannot be used.' },
};

function DecisionDialog({
  pack,
  decision,
  unit,
  onClose,
}: {
  pack: BatchPack;
  decision: Decision;
  unit: Batch['product']['unit'];
  onClose: () => void;
}) {
  const refresh = useRefreshMilk();
  const { title, button, effect } = decisions[decision];
  // The version this person sees, even if the page refreshes behind the dialog.
  const [seen] = useState(pack);
  const isHold = decision === 'HELD';
  const needsReason = decision !== 'RELEASED' || seen.status !== 'WAITING';
  const form = useForm(
    isHold ? holdPackSchema : decidePackSchema,
    async (values) => {
      const action = isHold ? 'hold' : 'decision';
      await apiSend('POST', `/admin/pack-batches/${seen.id}/${action}`, values);
      await refresh();
      onClose();
    },
    (values) => ({ ...values, decision, version: seen.version }),
  );
  return (
    <Dialog title={title} onClose={onClose}>
      <form {...form.formProps} className="space-y-5">
        <p>
          {seen.packs} x {formatQuantity(seen.size, unit)}, {seen.number}. {effect}
        </p>
        {seen.linked > 0 && decision !== 'RELEASED' && (
          <p className="text-destructive">
            {seen.linked} of them are already in orders. If customers received them, start a recall
            instead.
          </p>
        )}
        {form.formError && <Notice kind="error">{form.formError}</Notice>}
        {needsReason && <TextAreaField label="Reason" name="reason" error={form.errors.reason} />}
        <DialogButtons onClose={onClose}>
          <Button
            type="submit"
            variant={decision === 'REJECTED' ? 'destructive' : undefined}
            disabled={form.isSubmitting}
          >
            {button}
          </Button>
        </DialogButtons>
      </form>
    </Dialog>
  );
}
