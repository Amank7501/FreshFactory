import {
  changeStepResultSchema,
  createRefundRequestSchema,
  createReplacementSchema,
  deliveryOptionsSchema,
  formatDate,
  formatPaise,
  formatQuantity,
  orderStatusLabels,
  reasonSchema,
  rupeesToPaise,
  type AdminOrder,
  type PreparationStep,
} from '@freshfactory/contracts';
import {
  ApiError,
  apiGet,
  apiSend,
  Button,
  Dialog,
  LoadError,
  Loading,
  Notice,
  SelectField,
  TextAreaField,
  TextField,
  useForm,
} from '@freshfactory/ui';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { z } from 'zod';
import { DialogButtons } from './dialog-buttons.js';

const REASON_HINT = 'For staff only. The customer does not see it.';

/** Orders, tickets, requests and the dashboard all show parts of the same order. */
export function useRefreshOrders() {
  const queryClient = useQueryClient();
  return () =>
    Promise.all(
      [
        ['orders'],
        ['tickets'],
        ['refund-requests'],
        ['dashboard'],
        ['customers'],
        ['plans'],
        ['batches'],
      ].map((queryKey) => queryClient.invalidateQueries({ queryKey })),
    );
}

export function StepDialog({
  order,
  to,
  isUndo = false,
  onClose,
}: {
  order: AdminOrder;
  to: PreparationStep;
  isUndo?: boolean;
  onClose: () => void;
}) {
  const refresh = useRefreshOrders();
  const label = orderStatusLabels[to].toLowerCase();
  const [warning, setWarning] = useState<string | null>(null);
  const form = useForm(
    z.object({ reason: isUndo ? reasonSchema : reasonSchema.optional() }),
    async ({ reason }) => {
      const { problems, warnings } = changeStepResultSchema.parse(
        await apiSend('POST', '/admin/orders/status', {
          orderIds: [order.id],
          from: order.status,
          to,
          reason,
        }),
      );
      await refresh();
      if (problems[0]) throw new ApiError(problems[0].message, 409, 'CONFLICT');
      if (warnings[0]) setWarning(warnings[0].message);
      else onClose();
    },
  );
  if (warning) {
    return (
      <Dialog title={`Marked as ${label}`} onClose={onClose}>
        <Notice kind="error">{warning}</Notice>
        <Button className="mt-5" onClick={onClose}>
          Close
        </Button>
      </Dialog>
    );
  }
  return (
    <Dialog title={isUndo ? `Go back to ${label}?` : `Mark as ${label}?`} onClose={onClose}>
      <form {...form.formProps} className="space-y-5">
        <p className="text-muted-foreground">
          {to === 'DELIVERED' || order.status === 'DELIVERED'
            ? 'The customer gets an email about this.'
            : 'The customer sees the new status on their order.'}
        </p>
        {form.formError && <Notice kind="error">{form.formError}</Notice>}
        {isUndo && (
          <TextAreaField
            label="Reason"
            name="reason"
            hint={REASON_HINT}
            error={form.errors.reason}
          />
        )}
        <DialogButtons onClose={onClose}>
          <Button type="submit" disabled={form.isSubmitting}>
            {isUndo ? 'Go back' : 'Yes, mark it'}
          </Button>
        </DialogButtons>
      </form>
    </Dialog>
  );
}

export function RefundRequestDialog({
  orderId,
  refundablePaise,
  ticketId,
  onClose,
}: {
  orderId: string;
  refundablePaise: number;
  ticketId?: string;
  onClose: () => void;
}) {
  const refresh = useRefreshOrders();
  const form = useForm(
    createRefundRequestSchema,
    async (values) => {
      await apiSend('POST', `/admin/orders/${orderId}/refund-requests`, values);
      await refresh();
      onClose();
    },
    (values) => ({
      ...values,
      ticketId,
      amountPaise: rupeesToPaise(String(values.amountPaise)),
    }),
  );
  return (
    <Dialog title="Ask for a refund" onClose={onClose}>
      <form {...form.formProps} className="space-y-5">
        <p className="text-muted-foreground">
          Up to {formatPaise(refundablePaise)} can be returned. No money moves until an Owner/Admin
          approves.
        </p>
        {form.formError && <Notice kind="error">{form.formError}</Notice>}
        <TextField
          label="Amount in rupees"
          name="amountPaise"
          inputMode="decimal"
          error={form.errors.amountPaise}
        />
        <TextAreaField label="Reason" name="reason" hint={REASON_HINT} error={form.errors.reason} />
        <DialogButtons onClose={onClose}>
          <Button type="submit" disabled={form.isSubmitting}>
            Send request
          </Button>
        </DialogButtons>
      </form>
    </Dialog>
  );
}

export function ReplacementDialog({
  order,
  ticketId,
  onClose,
}: {
  order: AdminOrder;
  ticketId?: string;
  onClose: () => void;
}) {
  const refresh = useRefreshOrders();
  const [requestKey] = useState(() => crypto.randomUUID());
  const options = useQuery({
    queryKey: ['delivery-options', order.address.pincode],
    queryFn: ({ signal }) =>
      apiGet(`/delivery-options?pincode=${order.address.pincode}`, deliveryOptionsSchema, signal),
    gcTime: 0,
  });
  const open = (options.data?.dates ?? []).flatMap(({ date, slots }) =>
    slots.filter((slot) => !slot.reason).map((slot) => ({ date, slot })),
  );
  const form = useForm(
    createReplacementSchema,
    async (values) => {
      await apiSend('POST', `/admin/orders/${order.id}/replacement`, values);
      await refresh();
      onClose();
    },
    (values, data) => {
      const [date, slotId = ''] = String(data.get('slotId')).split('|');
      return {
        requestKey,
        ticketId,
        reason: values.reason,
        date,
        slotId,
        items: order.items
          .map(({ packId }) => ({ packId, quantity: Number(data.get(packId)) }))
          .filter((item) => item.quantity > 0),
      };
    },
  );
  return (
    <Dialog title="Send a free replacement" onClose={onClose}>
      {options.isPending && <Loading />}
      {options.isError && (
        <LoadError error={options.error} onRetry={() => void options.refetch()} />
      )}
      {options.isSuccess && (
        <form {...form.formProps} className="space-y-5">
          {form.formError && <Notice kind="error">{form.formError}</Notice>}
          {order.items.map((item) => (
            <TextField
              key={item.packId}
              label={`${item.name}, ${formatQuantity(item.size, item.unit)}`}
              name={item.packId}
              type="number"
              min={0}
              max={item.quantity}
              defaultValue={0}
              hint={`${item.quantity} in the order`}
            />
          ))}
          <SelectField
            label="Delivery"
            name="slotId"
            error={form.errors.slotId ?? form.errors.date}
            hint={open.length === 0 ? 'No delivery time is open for this address.' : undefined}
          >
            {open.map(({ date, slot }) => (
              <option key={`${date}|${slot.id}`} value={`${date}|${slot.id}`}>
                {formatDate(date)}, {slot.name}
              </option>
            ))}
          </SelectField>
          <TextAreaField
            label="Reason"
            name="reason"
            hint={REASON_HINT}
            error={form.errors.reason}
          />
          <DialogButtons onClose={onClose}>
            <Button type="submit" disabled={form.isSubmitting || open.length === 0}>
              Send replacement
            </Button>
          </DialogButtons>
        </form>
      )}
    </Dialog>
  );
}
