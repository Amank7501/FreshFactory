import {
  addDays,
  businessDate,
  collectionEventLabels,
  collectionSchema,
  collectionStatusLabels,
  correctCollectionSchema,
  createCollectionSchema,
  decideCollectionSchema,
  formatFullDate,
  formatInstant,
  formatMinutes,
  formatPercent,
  formatTemperature,
  hasPermission,
  milkSessionLabels,
  milkSessions,
  minutesToTime,
  timeToMinutes,
  type Collection,
  type DecideCollection,
} from '@freshfactory/contracts';
import {
  apiGet,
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
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { Facts } from '../data-table.js';
import { DialogButtons } from '../dialog-buttons.js';
import {
  litres,
  milkFieldLabels,
  minuteNow,
  reading,
  showMilkField,
  useFarmerChoices,
  useRefreshMilk,
} from '../milk.js';
import { decimalOrNull } from '../numbers.js';
import { MilkTests } from '../quality-results.js';
import { RecallButton } from '../recall-button.js';
import { Section } from '../section.js';
import { useStaff } from '../session.js';

const useCollection = (id: string) =>
  useQuery({
    queryKey: ['milk', 'one', id],
    queryFn: ({ signal }) =>
      apiGet(`/admin/collections/${encodeURIComponent(id)}`, collectionSchema, signal),
  });

const NOON = 12 * 60;
const prepareFields = (values: Record<string, unknown>) => ({
  ...values,
  minute: timeToMinutes(String(values.minute)),
  quantityMl: decimalOrNull(values.quantityMl, 3) ?? Number.NaN,
  temperature: decimalOrNull(values.temperature, 1),
  fat: decimalOrNull(values.fat, 2),
  snf: decimalOrNull(values.snf, 2),
});

export function NewCollectionPage() {
  const navigate = useNavigate();
  const refresh = useRefreshMilk();
  const farmers = useFarmerChoices(true);
  const [requestKey] = useState(() => crypto.randomUUID());
  const form = useForm(
    createCollectionSchema,
    async (values) => {
      const { id } = collectionSchema.parse(await apiSend('POST', '/admin/collections', values));
      await refresh();
      await navigate(`/collections/${id}`, { replace: true });
    },
    (values) => ({ ...prepareFields(values), requestKey }),
  );
  if (farmers.isPending) return <Loading />;
  if (farmers.isError)
    return <LoadError error={farmers.error} onRetry={() => void farmers.refetch()} />;
  return (
    <>
      <Link to="/collections" className="text-sm font-semibold text-primary underline">
        All collections
      </Link>
      <h1 className="mt-3 text-2xl font-bold">Record milk</h1>
      {farmers.data.length === 0 ? (
        <p className="mt-4">Add a farmer first.</p>
      ) : (
        <form {...form.formProps} className="mt-6 max-w-xl space-y-5">
          <SelectField label="Farmer" name="farmerId" defaultValue="" error={form.errors.farmerId}>
            <option value="">Choose</option>
            {farmers.data.map(({ id, name, farmName }) => (
              <option key={id} value={id}>
                {farmName ? `${name}, ${farmName}` : name}
              </option>
            ))}
          </SelectField>
          <Fields errors={form.errors} />
          {form.formError && <Notice kind="error">{form.formError}</Notice>}
          <Button type="submit" className="w-full sm:w-auto" disabled={form.isSubmitting}>
            {form.isSubmitting ? 'Saving' : 'Save milk'}
          </Button>
        </form>
      )}
    </>
  );
}

export function CorrectCollectionPage() {
  const { id = '' } = useParams();
  const query = useCollection(id);
  if (query.isPending) return <Loading />;
  if (query.isError) return <LoadError error={query.error} onRetry={() => void query.refetch()} />;
  return <CorrectForm collection={query.data} />;
}

function CorrectForm({ collection }: { collection: Collection }) {
  // A refresh in the background must not make an old form look up to date.
  const [seen] = useState(collection);
  const path = `/collections/${seen.id}`;
  const navigate = useNavigate();
  const refresh = useRefreshMilk();
  const form = useForm(
    correctCollectionSchema,
    async (values) => {
      await apiSend('PUT', `/admin${path}`, values);
      await refresh();
      await navigate(path, { replace: true });
    },
    (values) => ({ ...prepareFields(values), version: seen.version }),
  );
  return (
    <>
      <h1 className="text-2xl font-bold">Correct {seen.number}</h1>
      <p className="text-muted-foreground">
        {seen.farmer.name}. If the date, litres or readings change, someone must decide about this
        milk again.
      </p>
      <form {...form.formProps} className="mt-6 max-w-xl space-y-5">
        <Fields errors={form.errors} collection={seen} />
        <TextAreaField
          label="Reason"
          name="reason"
          hint="Not needed when you only add missing readings."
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

const decimal = (value: number | null | undefined, places: number) =>
  value === null || value === undefined ? '' : value / 10 ** places;

function Fields({
  errors,
  collection,
}: {
  errors: Record<string, string>;
  collection?: Collection;
}) {
  const [now] = useState(() => ({ date: businessDate(new Date()), minute: minuteNow() }));
  const minute = collection?.minute ?? now.minute;
  return (
    <>
      <div className="grid grid-cols-2 gap-4">
        <TextField
          label="Litres"
          name="quantityMl"
          inputMode="decimal"
          defaultValue={decimal(collection?.quantityMl, 3)}
          error={errors.quantityMl}
        />
        <TextField
          label="Temperature in °C"
          name="temperature"
          inputMode="decimal"
          defaultValue={decimal(collection?.temperature, 1)}
          error={errors.temperature}
        />
        <TextField
          label="Fat in %"
          name="fat"
          inputMode="decimal"
          defaultValue={decimal(collection?.fat, 2)}
          error={errors.fat}
        />
        <TextField
          label="SNF in %"
          name="snf"
          inputMode="decimal"
          defaultValue={decimal(collection?.snf, 2)}
          error={errors.snf}
        />
      </div>
      <p className="text-sm text-muted-foreground">
        Leave a reading empty if it is not measured yet. It is needed before the milk is accepted.
      </p>
      <div className="grid gap-4 sm:grid-cols-3">
        <SelectField
          label="Collected"
          name="session"
          defaultValue={collection?.session ?? (minute < NOON ? 'MORNING' : 'EVENING')}
        >
          {milkSessions.map((session) => (
            <option key={session} value={session}>
              {milkSessionLabels[session]}
            </option>
          ))}
        </SelectField>
        <TextField
          label="Date"
          name="date"
          type="date"
          defaultValue={collection?.date ?? now.date}
          error={errors.date}
        />
        <TextField
          label="Time"
          name="minute"
          type="time"
          defaultValue={minutesToTime(minute)}
          error={errors.minute}
        />
      </div>
      <TextField label="Place" name="place" defaultValue={collection?.place} error={errors.place} />
      <TextField
        label="Can or tanker number"
        name="container"
        defaultValue={collection?.container}
        hint="Optional."
        error={errors.container}
      />
      <TextField
        label="For delivery on"
        name="forDate"
        type="date"
        defaultValue={collection?.forDate ?? addDays(now.date, 1)}
        hint="Compared with the milk needed for that date."
        error={errors.forDate}
      />
      <TextAreaField
        label="Notes"
        name="notes"
        rows={2}
        defaultValue={collection?.notes}
        hint="Optional."
        error={errors.notes}
      />
    </>
  );
}

type Decision = DecideCollection['decision'];
const decisions: Record<Decision, { title: string; button: string }> = {
  ACCEPTED: { title: 'Accept this milk?', button: 'Accept' },
  HELD: { title: 'Put this milk on hold?', button: 'Put on hold' },
  REJECTED: { title: 'Reject this milk?', button: 'Reject' },
};

export function CollectionPage() {
  const { id = '' } = useParams();
  const { role } = useStaff();
  const [open, setOpen] = useState<Decision | null>(null);
  const query = useCollection(id);
  if (query.isPending) return <Loading />;
  if (query.isError) return <LoadError error={query.error} onRetry={() => void query.refetch()} />;

  const collection = query.data;
  const { status, problems, isLocked } = collection;
  const canDecide = hasPermission(role, 'milk.decide') && !isLocked;
  const canRecord = hasPermission(role, 'milk.record');
  return (
    <>
      <Link to="/collections" className="text-sm font-semibold text-primary underline">
        All collections
      </Link>
      <div className="mt-3 flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold">
            {litres(collection.quantityMl)} from {collection.farmer.name}
          </h1>
          <p className="text-muted-foreground">
            {collection.number}.{' '}
            <strong className="text-foreground">{collectionStatusLabels[status]}</strong>
          </p>
        </div>
        {canRecord && (
          <Link to="/collections/new" className={buttonVariants({ variant: 'outline' })}>
            Record more milk
          </Link>
        )}
      </div>
      <div className="mt-5 max-w-3xl space-y-3">
        {isLocked && (
          <Notice>
            This milk is in an approved settlement, so it cannot change. Add a correction to the
            next settlement instead.
          </Notice>
        )}
        {problems.length > 0 && (status === 'RECORDED' || status === 'HELD') && (
          <Notice kind="error">This milk cannot be accepted. {problems.join(' ')}</Notice>
        )}
      </div>
      {!isLocked && (
        <div className="mt-5 flex flex-wrap gap-3">
          {canDecide && status !== 'ACCEPTED' && problems.length === 0 && (
            <Button onClick={() => setOpen('ACCEPTED')}>Accept</Button>
          )}
          {canDecide && status !== 'HELD' && (
            <Button variant="outline" onClick={() => setOpen('HELD')}>
              Put on hold
            </Button>
          )}
          {canDecide && status !== 'REJECTED' && (
            <Button variant="destructive" onClick={() => setOpen('REJECTED')}>
              Reject
            </Button>
          )}
          {canRecord && (
            <Link
              to={`/collections/${id}/correct`}
              className={buttonVariants({ variant: 'outline' })}
            >
              Correct or add readings
            </Link>
          )}
        </div>
      )}
      <div className="mt-8 grid gap-10 lg:grid-cols-2">
        <Section title="Milk">
          <Facts
            items={[
              ['Temperature', reading(collection.temperature, formatTemperature)],
              ['Fat', reading(collection.fat, formatPercent)],
              ['SNF', reading(collection.snf, formatPercent)],
              [
                'Collected',
                `${formatFullDate(collection.date)}, ${formatMinutes(collection.minute)} (${milkSessionLabels[collection.session].toLowerCase()})`,
              ],
              ['Place', collection.place],
              ['Can or tanker', collection.container || 'Not given'],
              ['For delivery on', formatFullDate(collection.forDate)],
              [
                'Farmer',
                <Link
                  key="farmer"
                  to={`/farmers/${collection.farmer.id}`}
                  className="text-primary underline"
                >
                  {collection.farmer.name}
                </Link>,
              ],
              ...(collection.notes ? ([['Notes', collection.notes]] as [string, string][]) : []),
            ]}
          />
        </Section>
        <Section title="History">
          <ol className="divide-y divide-border border-y border-border">
            {collection.events.map((event) => (
              <li key={event.id} className="py-2">
                <p>
                  <span className="font-medium">{collectionEventLabels[event.type]}</span> by{' '}
                  {event.by}
                </p>
                {Object.entries(event.after ?? {}).map(([key, value]) => (
                  <p key={key} className="text-sm">
                    {milkFieldLabels[key] ?? key}: {show(key, event.before?.[key])} to{' '}
                    {show(key, value)}
                  </p>
                ))}
                {event.reason && <p className="text-sm">Reason: {event.reason}</p>}
                <p className="text-sm text-muted-foreground">{formatInstant(event.at)}</p>
              </li>
            ))}
          </ol>
        </Section>
      </div>
      {hasPermission(role, 'batches.view') && (
        <MilkTests collection={collection}>
          {hasPermission(role, 'batches.record') && (
            <RecallButton source="MILK" id={id} number={collection.number} />
          )}
        </MilkTests>
      )}
      {open && (
        <DecisionDialog collection={collection} decision={open} onClose={() => setOpen(null)} />
      )}
    </>
  );
}

const show = (key: string, value: unknown): string =>
  value === null || value === undefined || value === ''
    ? 'none'
    : (showMilkField(key, value) ?? String(value));

function DecisionDialog({
  collection,
  decision,
  onClose,
}: {
  collection: Collection;
  decision: Decision;
  onClose: () => void;
}) {
  const refresh = useRefreshMilk();
  const { title, button } = decisions[decision];
  // The figures and version this person sees, even if the page refreshes behind the dialog.
  const [seen] = useState(collection);
  const needsReason = decision !== 'ACCEPTED' || seen.status !== 'RECORDED';
  const form = useForm(
    decideCollectionSchema,
    async (values) => {
      await apiSend('POST', `/admin/collections/${seen.id}/decision`, values);
      await refresh();
      onClose();
    },
    (values) => ({ ...values, decision, version: seen.version }),
  );
  return (
    <Dialog title={title} onClose={onClose}>
      <form {...form.formProps} className="space-y-5">
        <p>
          {litres(seen.quantityMl)} from {seen.farmer.name}.{' '}
          {reading(seen.temperature, formatTemperature)}, fat {reading(seen.fat, formatPercent)},
          SNF {reading(seen.snf, formatPercent)}.
        </p>
        <p className="text-muted-foreground">Only accepted milk is used and paid for.</p>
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
