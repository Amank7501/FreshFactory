import { recallSchema, startRecallSchema, type StartRecall } from '@freshfactory/contracts';
import { apiSend, Button, Dialog, Notice, TextAreaField, useForm } from '@freshfactory/ui';
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { DialogButtons } from './dialog-buttons.js';
import { useRefreshMilk } from './milk.js';

export function RecallButton(props: { source: StartRecall['source']; id: string; number: string }) {
  const [isOpen, setIsOpen] = useState(false);
  return (
    <>
      <Button variant="destructive" onClick={() => setIsOpen(true)}>
        Start a recall
      </Button>
      {isOpen && <RecallDialog {...props} onClose={() => setIsOpen(false)} />}
    </>
  );
}

const effects: Record<StartRecall['source'], string> = {
  MILK: 'Every pack made from this milk is blocked for good, and the milk cannot be used again.',
  BATCH: 'Every pack from this batch is blocked for good.',
  PACKS: 'These packs are blocked for good. Other packs from the same batch are not.',
};

function RecallDialog({
  source,
  id,
  number,
  onClose,
}: {
  source: StartRecall['source'];
  id: string;
  number: string;
  onClose: () => void;
}) {
  const navigate = useNavigate();
  const refresh = useRefreshMilk();
  const [requestKey] = useState(() => crypto.randomUUID());
  const form = useForm(
    startRecallSchema,
    async (values) => {
      const recall = recallSchema.parse(await apiSend('POST', '/admin/recalls', values));
      await refresh();
      await navigate(`/recalls/${recall.id}`);
    },
    (values) => ({ ...values, requestKey, source, id }),
  );
  return (
    <Dialog title={`Recall ${number}?`} onClose={onClose}>
      <form {...form.formProps} className="space-y-5">
        <p>{effects[source]}</p>
        <p className="text-muted-foreground">
          You will see the affected orders next. No customer is messaged yet.
        </p>
        {form.formError && <Notice kind="error">{form.formError}</Notice>}
        <TextAreaField label="Reason" name="reason" error={form.errors.reason} />
        <DialogButtons onClose={onClose}>
          <Button type="submit" variant="destructive" disabled={form.isSubmitting}>
            Start recall
          </Button>
        </DialogButtons>
      </form>
    </Dialog>
  );
}
