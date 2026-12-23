import {
  addressSchema,
  formatMinutes,
  formatPaise,
  listOf,
  weekdayName,
  weekdayOf,
  type Address,
  type DeliveryOptions,
  type UpdateSubscription,
} from '@freshfactory/contracts';
import {
  apiGet,
  Button,
  cn,
  LoadError,
  Loading,
  Notice,
  SelectField,
  TextField,
  useForm,
} from '@freshfactory/ui';
import { useQuery } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
import type { z } from 'zod';
import { useDeliveryOptions } from './delivery-place.js';
import { AddressForm, addressesKey } from './pages/addresses.js';
import { usePublicConfig } from './session.js';

const WEEK = [1, 2, 3, 4, 5, 6, 0];

interface PlanSlot {
  id: string;
  label: string;
  /** Weekdays without a delivery at this time. */
  closedDays: Set<number>;
}

/** The delivery times of an area, gathered from the dates that can be booked now. */
function slotsIn(options: DeliveryOptions): PlanSlot[] {
  const slots = new Map<string, PlanSlot>();
  for (const { date, slots: onDate } of options.dates) {
    for (const { id, name, startMinute, endMinute, reason } of onDate) {
      const label = `${name}, ${formatMinutes(startMinute)} to ${formatMinutes(endMinute)}`;
      const slot = slots.get(id) ?? { id, label, closedDays: new Set<number>() };
      if (reason === 'NOT_THAT_DAY') slot.closedDays.add(weekdayOf(date));
      slots.set(id, slot);
    }
  }
  return [...slots.values()];
}

/** The choices a customer makes when starting a plan, and can change later. */
export function PlanForm<S extends z.ZodType>({
  schema,
  initial,
  pricePaise,
  extra,
  submitLabel,
  children,
  onSave,
  onClose,
}: {
  schema: S;
  initial: Partial<UpdateSubscription>;
  /** For one pack. Null when it cannot be bought now. */
  pricePaise: number | null;
  /** Values the schema needs that are not on the form. */
  extra?: Record<string, unknown>;
  submitLabel: string;
  /** More fields, given the current problems. */
  children?: (errors: Record<string, string>) => ReactNode;
  onSave: (values: z.output<S>) => Promise<void>;
  onClose: () => void;
}) {
  const addresses = useQuery({
    queryKey: addressesKey,
    queryFn: ({ signal }) => apiGet('/me/addresses', listOf(addressSchema), signal),
  });
  const [addressId, setAddressId] = useState(initial.addressId);
  const [isAdding, setIsAdding] = useState(false);
  const [slotId, setSlotId] = useState(initial.slotId);
  const [days, setDays] = useState(initial.weekdays ?? []);
  const [quantity, setQuantity] = useState(String(initial.quantity ?? 1));

  const items = addresses.data?.items ?? [];
  const address = items.find((a) => a.id === addressId) ?? items.find((a) => a.isDefault);
  const options = useDeliveryOptions(address?.pincode ?? null);
  const slots = options.data ? slotsIn(options.data) : [];
  const slot = slots.find((s) => s.id === slotId) ?? slots[0];
  const chosenDays = days.filter((day) => !slot?.closedDays.has(day));
  const form = useForm(schema, onSave, (values) => ({
    ...values,
    ...extra,
    weekdays: chosenDays,
    slotId: slot?.id ?? '',
    addressId: address?.id ?? '',
  }));
  const feePaise = usePublicConfig().data?.subscriptions?.deliveryFeePaise;

  if (addresses.isPending) return <Loading />;
  if (addresses.isError) {
    return <LoadError error={addresses.error} onRetry={() => void addresses.refetch()} />;
  }
  if (isAdding || !address) {
    return (
      <AddressForm
        address={null}
        isFirst={items.length === 0}
        onDone={(saved) => {
          if (saved) setAddressId(saved.id);
          else if (!address) onClose();
          setIsAdding(false);
        }}
      />
    );
  }

  const count = Number(quantity);
  const isCount = Number.isInteger(count) && count > 0;
  return (
    <form {...form.formProps} className="mt-6 space-y-6">
      {form.formError && <Notice kind="error">{form.formError}</Notice>}
      <TextField
        label="Packs for each delivery"
        name="quantity"
        type="number"
        min={1}
        value={quantity}
        onChange={(event) => setQuantity(event.target.value)}
        error={form.errors.quantity}
      />
      <div>
        <SelectField
          label="Deliver to"
          name="addressId"
          value={address.id}
          onChange={(event) => setAddressId(event.target.value)}
          error={form.errors.addressId}
        >
          {items.map((a: Address) => (
            <option key={a.id} value={a.id}>
              {a.recipientName}, {a.line1}, {a.pincode}
            </option>
          ))}
        </SelectField>
        <Button variant="ghost" className="px-0" onClick={() => setIsAdding(true)}>
          Add another address
        </Button>
      </div>
      {options.isPending && <Loading />}
      {options.isError && (
        <LoadError error={options.error} onRetry={() => void options.refetch()} />
      )}
      {options.data && slots.length === 0 && (
        <Notice kind="error">
          {options.data.served
            ? 'There are no delivery times here yet.'
            : `We do not deliver to ${address.pincode} yet. Choose another address.`}
        </Notice>
      )}
      {slot && (
        <>
          <SelectField
            label="Delivery time"
            name="slotId"
            value={slot.id}
            onChange={(event) => setSlotId(event.target.value)}
            error={form.errors.slotId}
          >
            {slots.map(({ id, label }) => (
              <option key={id} value={id}>
                {label}
              </option>
            ))}
          </SelectField>
          <fieldset>
            <legend className="text-sm font-medium">Days</legend>
            <div className="mt-2 grid grid-cols-4 gap-2 sm:grid-cols-7">
              {WEEK.map((day) => {
                const isClosed = slot.closedDays.has(day);
                return (
                  <label
                    key={day}
                    className={cn(
                      'flex h-11 cursor-pointer items-center justify-center gap-2 rounded-lg border border-input text-sm font-medium has-checked:border-primary',
                      isClosed && 'cursor-not-allowed text-muted-foreground opacity-60',
                    )}
                  >
                    <input
                      type="checkbox"
                      name="weekdays"
                      className="size-4 accent-primary"
                      disabled={isClosed}
                      checked={chosenDays.includes(day)}
                      onChange={(event) =>
                        setDays(
                          event.target.checked
                            ? [...chosenDays, day]
                            : chosenDays.filter((d) => d !== day),
                        )
                      }
                    />
                    {weekdayName(day)}
                  </label>
                );
              })}
            </div>
            {form.errors.weekdays && (
              <p role="alert" className="mt-1.5 text-sm font-medium text-destructive">
                {form.errors.weekdays}
              </p>
            )}
          </fieldset>
          {children?.(form.errors)}
          {pricePaise !== null && feePaise !== undefined && isCount && (
            <p>
              <strong>{formatPaise(pricePaise * count + feePaise)} for each delivery</strong>
              <span className="block text-sm text-muted-foreground">
                {feePaise > 0 && `Includes ${formatPaise(feePaise)} for delivery. `}
                Taken from your balance when orders close for that day, at the price then.
              </span>
            </p>
          )}
          <div className="flex flex-wrap gap-3">
            <Button type="submit" disabled={form.isSubmitting}>
              {form.isSubmitting ? 'Saving' : submitLabel}
            </Button>
            <Button variant="outline" onClick={onClose}>
              Back
            </Button>
          </div>
        </>
      )}
    </form>
  );
}
