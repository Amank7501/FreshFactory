import {
  batchLinksSchema,
  fillResultSchema,
  formatFullDate,
  formatQuantity,
  hasPermission,
  linkResultSchema,
  orderPacksSchema,
  packStatusLabels,
  unlinkPacksSchema,
  type FillResult,
  type LinkedPack,
  type Preparation,
  type UnlinkPacks,
} from '@freshfactory/contracts';
import {
  apiGet,
  apiSend,
  Button,
  Dialog,
  LoadError,
  messageOf,
  Notice,
  SelectField,
  TextAreaField,
  useForm,
} from '@freshfactory/ui';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router';
import { DialogButtons } from './dialog-buttons.js';
import { Section } from './section.js';
import { useStaff } from './session.js';

const linksKey = ['batches', 'links'];

function PackName({ pack }: { pack: LinkedPack }) {
  return (
    <>
      <Link to={`/batches/${pack.batchId}`} className="font-semibold text-primary underline">
        {pack.number}
      </Link>
      {pack.code !== pack.number && `, code ${pack.code}`}
      {pack.status !== 'RELEASED' && (
        <strong className="text-destructive">
          {' '}
          {packStatusLabels[pack.status]}. Do not deliver these packs.
        </strong>
      )}
    </>
  );
}

/** Fills every order of a date from free packs, and says what is missing. */
export function FillOrders({ date }: { date: string }) {
  const queryClient = useQueryClient();
  const [isSaving, setIsSaving] = useState(false);
  const [result, setResult] = useState<FillResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const fill = async () => {
    setIsSaving(true);
    setError(null);
    setResult(null);
    try {
      setResult(
        fillResultSchema.parse(await apiSend('POST', '/admin/stock/fill-orders', { date })),
      );
    } catch (e) {
      setError(messageOf(e));
    } finally {
      await queryClient.invalidateQueries({ queryKey: ['batches'] });
      setIsSaving(false);
    }
  };
  return (
    <div className="mt-4 max-w-2xl space-y-3 print:hidden">
      <Button disabled={isSaving} onClick={() => void fill()}>
        {isSaving ? 'Filling' : 'Fill orders from stock'}
      </Button>
      <p className="text-sm text-muted-foreground">
        Uses released packs that expire first. An order can be packed only when all of its packs
        have a batch.
      </p>
      {error && <Notice kind="error">{error}</Notice>}
      {result && (
        <Notice kind={result.missing.length > 0 ? 'error' : 'info'}>
          {result.linked === 1 ? '1 pack was' : `${result.linked} packs were`} put into orders.
          {result.missing.length === 0 && ' Nothing is missing.'}
          {result.missing.map(({ packId, name, size, unit, missing }) => (
            <span key={packId} className="block">
              {missing} x {name}, {formatQuantity(size, unit)} missing
            </span>
          ))}
        </Notice>
      )}
    </div>
  );
}

/** Chooses the batch that fills one delivery slot. */
export function SlotPacks({ date, slot }: { date: string; slot: Preparation['slots'][number] }) {
  const queryClient = useQueryClient();
  const [removing, setRemoving] = useState<LinkedPack | null>(null);
  const [message, setMessage] = useState<{ kind: 'info' | 'error'; text: string } | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const query = useQuery({
    queryKey: [...linksKey, date],
    queryFn: ({ signal }) => apiGet(`/admin/batch-links?date=${date}`, batchLinksSchema, signal),
  });
  if (query.isError) return <LoadError error={query.error} onRetry={() => void query.refetch()} />;
  const items = query.data?.slots.find(({ slotId }) => slotId === slot.slotId)?.items ?? [];
  const { slotId } = slot;

  const link = async (packBatchId: string) => {
    setIsSaving(true);
    setMessage(null);
    try {
      const { linked, stillMissing } = linkResultSchema.parse(
        await apiSend('POST', '/admin/batch-links', { date, slotId, packBatchId }),
      );
      const left = stillMissing > 0 ? ` ${stillMissing} still have no batch.` : '';
      setMessage({ kind: 'info', text: `${linked} packs linked.${left}` });
    } catch (error) {
      setMessage({ kind: 'error', text: messageOf(error) });
    } finally {
      await queryClient.invalidateQueries({ queryKey: ['batches'] });
      setIsSaving(false);
    }
  };
  return (
    <div className="mt-4 rounded-lg border border-border p-4 print:hidden">
      <h3 className="font-semibold">Batches in these orders</h3>
      <p className="text-sm text-muted-foreground">
        A recall uses this to find the right customers. Link again if new orders arrive.
      </p>
      {message && (
        <div className="mt-3">
          <Notice kind={message.kind}>{message.text}</Notice>
        </div>
      )}
      <ul className="mt-2 divide-y divide-border">
        {items.map(({ packId, total, linked, choices }) => {
          const item = slot.items.find((i) => i.packId === packId);
          const missing = total - linked.reduce((sum, pack) => sum + pack.quantity, 0);
          const name = item ? `${item.name}, ${formatQuantity(item.size, item.unit)}` : 'Packs';
          return (
            <li key={packId} className="py-3">
              <p className="font-medium">{name}</p>
              <p className={missing > 0 ? 'text-sm text-destructive' : 'text-sm'}>
                {missing > 0
                  ? `${missing} of ${total} packs have no batch yet.`
                  : `All ${total} packs have a batch.`}
              </p>
              {linked.map((pack) => (
                <div key={pack.id} className="flex flex-wrap items-center gap-x-4">
                  <p className="text-sm">
                    {pack.quantity} from <PackName pack={pack} />
                  </p>
                  <Button
                    variant="ghost"
                    className="px-0"
                    aria-label={`Remove ${pack.number}`}
                    onClick={() => setRemoving(pack)}
                  >
                    Remove
                  </Button>
                </div>
              ))}
              {missing > 0 && choices.length === 0 && (
                <p className="text-sm">No released packs are left that last until this date.</p>
              )}
              {missing > 0 && choices.length > 0 && (
                <form
                  className="mt-2 flex flex-wrap items-end gap-3"
                  onSubmit={(event) => {
                    event.preventDefault();
                    void link(String(new FormData(event.currentTarget).get('pack')));
                  }}
                >
                  <SelectField label={`Batch for ${name}`} name="pack">
                    {choices.map((pack) => (
                      <option key={pack.id} value={pack.id}>
                        {pack.code}, {pack.quantity} left, use by {formatFullDate(pack.useBy!)}
                      </option>
                    ))}
                  </SelectField>
                  <Button type="submit" variant="outline" disabled={isSaving}>
                    Link
                  </Button>
                </form>
              )}
            </li>
          );
        })}
      </ul>
      {removing && (
        <UnlinkDialog pack={removing} from={{ date, slotId }} onClose={() => setRemoving(null)} />
      )}
    </div>
  );
}

export function OrderPacks({ orderId }: { orderId: string }) {
  const canLink = hasPermission(useStaff().role, 'batches.link');
  const [removing, setRemoving] = useState<LinkedPack | null>(null);
  const query = useQuery({
    queryKey: [...linksKey, 'order', orderId],
    queryFn: ({ signal }) => apiGet(`/admin/orders/${orderId}/packs`, orderPacksSchema, signal),
  });
  return (
    <Section title="Batches">
      {query.isError && <LoadError error={query.error} onRetry={() => void query.refetch()} />}
      <ul className="divide-y divide-border">
        {query.data?.items.map((pack) => (
          <li key={`${pack.id} ${pack.size}`} className="py-2">
            {pack.quantity} x {pack.name}, {formatQuantity(pack.size, pack.unit)} from{' '}
            <PackName pack={pack} />
            {canLink && (
              <Button
                variant="ghost"
                className="ml-3 px-0"
                aria-label={`Remove ${pack.number}`}
                onClick={() => setRemoving(pack)}
              >
                Remove
              </Button>
            )}
          </li>
        ))}
      </ul>
      {query.data && query.data.withoutBatch > 0 && (
        <p className="text-muted-foreground">
          No batch is recorded for {query.data.withoutBatch} of the packs. Batches are chosen on the
          preparation page.
        </p>
      )}
      {removing && (
        <UnlinkDialog pack={removing} from={{ orderId }} onClose={() => setRemoving(null)} />
      )}
    </Section>
  );
}

function UnlinkDialog({
  pack,
  from,
  onClose,
}: {
  pack: LinkedPack;
  from: UnlinkPacks['from'];
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const form = useForm(
    unlinkPacksSchema,
    async (values) => {
      await apiSend('POST', '/admin/batch-links/remove', values);
      await queryClient.invalidateQueries({ queryKey: ['batches'] });
      onClose();
    },
    (values) => ({ ...values, packBatchId: pack.id, from }),
  );
  return (
    <Dialog title={`Remove ${pack.number}?`} onClose={onClose}>
      <form {...form.formProps} className="space-y-5">
        <p>
          Only do this if these packs did not go into{' '}
          {'orderId' in from ? 'this order' : 'the orders of this slot'}. Otherwise a recall would
          miss the customer.
        </p>
        {form.formError && <Notice kind="error">{form.formError}</Notice>}
        <TextAreaField label="Reason" name="reason" error={form.errors.reason} />
        <DialogButtons onClose={onClose}>
          <Button type="submit" variant="destructive" disabled={form.isSubmitting}>
            Remove
          </Button>
        </DialogButtons>
      </form>
    </Dialog>
  );
}
