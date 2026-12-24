import {
  closeRecallSchema,
  countRecallSchema,
  formatInstant,
  formatQuantity,
  hasPermission,
  recallEventLabels,
  recallMessageSchema,
  recallNoteSchema,
  recallSchema,
  type Recall,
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
  TextAreaField,
  TextField,
  useForm,
} from '@freshfactory/ui';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useParams } from 'react-router';
import { AffectedOrders } from '../affected-orders.js';
import { Cell, DataTable } from '../data-table.js';
import { DialogButtons } from '../dialog-buttons.js';
import { useRefreshMilk } from '../milk.js';
import { toNumber } from '../numbers.js';
import { Section } from '../section.js';
import { useStaff } from '../session.js';

type RecallPack = Recall['packs'][number];

export function RecallPage() {
  const { id = '' } = useParams();
  const { role } = useStaff();
  const [open, setOpen] = useState<'message' | 'note' | 'close' | RecallPack | null>(null);
  const query = useQuery({
    queryKey: ['batches', 'recall', id],
    queryFn: ({ signal }) =>
      apiGet(`/admin/recalls/${encodeURIComponent(id)}`, recallSchema, signal),
  });
  if (query.isPending) return <Loading />;
  if (query.isError) return <LoadError error={query.error} onRetry={() => void query.refetch()} />;

  const recall = query.data;
  const canClose = recall.open && hasPermission(role, 'recalls.close');
  const canRecord = recall.open && hasPermission(role, 'batches.record');
  const close = () => setOpen(null);
  const sourcePath = recall.source === 'MILK' ? 'collections' : 'batches';
  return (
    <>
      <Link to="/recalls" className="text-sm font-semibold text-primary underline">
        All recalls
      </Link>
      <div className="mt-3 flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold">
            Recall {recall.number}: {recall.open ? 'open' : 'closed'}
          </h1>
          <p>
            Of{' '}
            <Link
              to={`/${sourcePath}/${recall.sourceId}`}
              className="font-semibold text-primary underline"
            >
              {recall.sourceNumber}
            </Link>
            , started by {recall.startedBy}, {formatInstant(recall.startedAt)}
          </p>
          <p>Reason: {recall.reason}</p>
          {recall.result && (
            <p>
              Result: {recall.result} Closed by {recall.closedBy}.
            </p>
          )}
        </div>
        <div className="flex flex-wrap gap-3">
          {canRecord && (
            <Button variant="outline" onClick={() => setOpen('note')}>
              Add a note
            </Button>
          )}
          {canClose && recall.customers.withPossible > 0 && (
            <Button onClick={() => setOpen('message')}>Message customers</Button>
          )}
          {canClose && (
            <Button variant="outline" onClick={() => setOpen('close')}>
              Close recall
            </Button>
          )}
        </div>
      </div>
      <div className="mt-8 space-y-10">
        <Section title="Blocked packs">
          {recall.packs.length === 0 ? (
            <p className="text-muted-foreground">No packs were made from this milk or batch.</p>
          ) : (
            <DataTable
              columns={['Packs', '>Made', '>Kept aside', '>Destroyed', '>Not recovered', '']}
            >
              {recall.packs.map((pack) => (
                <tr key={pack.id}>
                  <Cell>
                    <Link
                      to={`/batches/${pack.batchId}`}
                      className="font-semibold text-primary underline"
                    >
                      {pack.number}
                    </Link>
                    <span className="block">
                      {pack.productName}, {formatQuantity(pack.size, pack.unit)}
                      {pack.code !== pack.number && `, code ${pack.code}`}
                    </span>
                  </Cell>
                  <Cell isNumber>{pack.packs}</Cell>
                  <Cell isNumber>{pack.kept}</Cell>
                  <Cell isNumber>{pack.destroyed}</Cell>
                  <Cell isNumber>{pack.lost}</Cell>
                  <Cell>
                    {canRecord && (
                      <Button
                        variant="ghost"
                        className="px-0"
                        aria-label={`Count ${pack.number}`}
                        onClick={() => setOpen(pack)}
                      >
                        Count
                      </Button>
                    )}
                  </Cell>
                </tr>
              ))}
            </DataTable>
          )}
        </Section>
        <Section title="Affected orders">
          <AffectedOrders orders={recall.orders} empty="No order is linked to these packs." />
        </Section>
        <Section title="Possibly affected orders">
          <p className="mb-2 text-sm text-muted-foreground">
            Packed or delivered with the same pack size and fitting dates, but no batch was
            recorded.
          </p>
          <AffectedOrders orders={recall.possibleOrders} empty="None." />
        </Section>
        <Section title="What was done">
          <ol className="divide-y divide-border border-y border-border">
            {recall.events.map((event) => (
              <li key={event.id} className="py-2">
                <p>
                  <span className="font-medium">{recallEventLabels[event.type]}</span> by {event.by}
                </p>
                <p className="text-sm whitespace-pre-line">{event.text}</p>
                <p className="text-sm text-muted-foreground">{formatInstant(event.at)}</p>
              </li>
            ))}
          </ol>
        </Section>
      </div>
      {open === 'message' && <MessageDialog recall={recall} onClose={close} />}
      {open === 'note' && <NoteDialog id={id} onClose={close} />}
      {open === 'close' && <CloseDialog id={id} onClose={close} />}
      {open && typeof open === 'object' && <CountDialog id={id} pack={open} onClose={close} />}
    </>
  );
}

const people = (count: number) => (count === 1 ? '1 customer' : `${count} customers`);

function MessageDialog({ recall, onClose }: { recall: Recall; onClose: () => void }) {
  const refresh = useRefreshMilk();
  // The customers this person sees, even if the page refreshes behind the dialog.
  const [{ affected, withPossible }] = useState(recall.customers);
  const [requestKey] = useState(() => crypto.randomUUID());
  const [includePossible, setIncludePossible] = useState(affected === 0);
  const customers = includePossible ? withPossible : affected;
  const form = useForm(
    recallMessageSchema,
    async (values) => {
      await apiSend('POST', `/admin/recalls/${recall.id}/messages`, values);
      await refresh();
      onClose();
    },
    (values) => ({ ...values, requestKey, includePossible, customers }),
  );
  return (
    <Dialog title="Message customers" onClose={onClose}>
      <form {...form.formProps} className="space-y-5">
        <p>
          This goes to <strong>{people(customers)}</strong> in the app and by email. Their order
          numbers are added at the end. It cannot be taken back.
        </p>
        {withPossible > affected && (
          <CheckboxField
            label={`Also ${people(withPossible - affected)} with possibly affected orders`}
            checked={includePossible}
            onChange={(event) => setIncludePossible(event.target.checked)}
          />
        )}
        <TextField label="Title" name="title" error={form.errors.title} />
        <TextAreaField
          label="Message"
          name="text"
          rows={6}
          hint="Say which product, what to do with it, and how to reach you."
          error={form.errors.text}
        />
        {form.formError && <Notice kind="error">{form.formError}</Notice>}
        <DialogButtons onClose={onClose}>
          <Button type="submit" disabled={form.isSubmitting || customers === 0}>
            Send to {people(customers)}
          </Button>
        </DialogButtons>
      </form>
    </Dialog>
  );
}

function NoteDialog({ id, onClose }: { id: string; onClose: () => void }) {
  const refresh = useRefreshMilk();
  const form = useForm(recallNoteSchema, async (values) => {
    await apiSend('POST', `/admin/recalls/${id}/notes`, values);
    await refresh();
    onClose();
  });
  return (
    <Dialog title="Add a note" onClose={onClose}>
      <form {...form.formProps} className="space-y-5">
        <TextAreaField
          label="Note"
          name="text"
          hint="Such as a phone call. Use order numbers, not customer names."
          error={form.errors.text}
        />
        {form.formError && <Notice kind="error">{form.formError}</Notice>}
        <DialogButtons onClose={onClose}>
          <Button type="submit" disabled={form.isSubmitting}>
            Save note
          </Button>
        </DialogButtons>
      </form>
    </Dialog>
  );
}

function CountDialog({ id, pack, onClose }: { id: string; pack: RecallPack; onClose: () => void }) {
  const refresh = useRefreshMilk();
  const form = useForm(
    countRecallSchema,
    async (values) => {
      await apiSend('PUT', `/admin/recalls/${id}/packs/${pack.id}`, values);
      await refresh();
      onClose();
    },
    (values) => ({
      kept: toNumber(values.kept),
      destroyed: toNumber(values.destroyed),
      lost: toNumber(values.lost),
    }),
  );
  return (
    <Dialog title={`Count ${pack.number}`} onClose={onClose}>
      <form {...form.formProps} className="space-y-5">
        <p>
          {pack.packs} packs were made. Enter where all of them are now. Packs that were written off
          earlier count as destroyed.
        </p>
        <TextField
          label="Kept aside"
          name="kept"
          type="number"
          min={0}
          defaultValue={pack.kept}
          error={form.errors.kept}
        />
        <TextField
          label="Destroyed"
          name="destroyed"
          type="number"
          min={0}
          defaultValue={pack.destroyed}
          error={form.errors.destroyed}
        />
        <TextField
          label="Not recovered"
          name="lost"
          type="number"
          min={0}
          defaultValue={pack.lost}
          hint="Used, thrown away by the customer or unknown."
          error={form.errors.lost}
        />
        {form.formError && <Notice kind="error">{form.formError}</Notice>}
        <DialogButtons onClose={onClose}>
          <Button type="submit" disabled={form.isSubmitting}>
            Save count
          </Button>
        </DialogButtons>
      </form>
    </Dialog>
  );
}

function CloseDialog({ id, onClose }: { id: string; onClose: () => void }) {
  const refresh = useRefreshMilk();
  const form = useForm(closeRecallSchema, async (values) => {
    await apiSend('POST', `/admin/recalls/${id}/close`, values);
    await refresh();
    onClose();
  });
  return (
    <Dialog title="Close this recall?" onClose={onClose}>
      <form {...form.formProps} className="space-y-5">
        <p>
          Every pack must be counted. The packs stay blocked, and the recall cannot be reopened.
        </p>
        <TextAreaField
          label="What happened"
          name="result"
          hint="The cause, what was done and how to prevent it."
          error={form.errors.result}
        />
        {form.formError && <Notice kind="error">{form.formError}</Notice>}
        <DialogButtons onClose={onClose}>
          <Button type="submit" disabled={form.isSubmitting}>
            Close recall
          </Button>
        </DialogButtons>
      </form>
    </Dialog>
  );
}
