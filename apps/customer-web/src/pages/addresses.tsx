import { addressInputSchema, addressSchema, listOf, type Address } from '@freshfactory/contracts';
import {
  apiGet,
  apiSend,
  Button,
  CheckboxField,
  cn,
  Dialog,
  LoadError,
  Loading,
  messageOf,
  Notice,
  TextAreaField,
  TextField,
  useForm,
} from '@freshfactory/ui';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useServed } from '../delivery-place.js';
import { useCustomer } from '../session.js';

export const addressesKey = ['addresses'];

export function AddressesPage() {
  const addresses = useQuery({
    queryKey: addressesKey,
    queryFn: ({ signal }) => apiGet('/me/addresses', listOf(addressSchema), signal),
  });
  const [editing, setEditing] = useState<Address | 'new' | null>(null);
  const [deleting, setDeleting] = useState<Address | null>(null);

  if (addresses.isPending) return <Loading />;
  if (addresses.isError) {
    return <LoadError error={addresses.error} onRetry={() => void addresses.refetch()} />;
  }
  if (editing) {
    return (
      <AddressForm
        address={editing === 'new' ? null : editing}
        isFirst={addresses.data.items.length === 0}
        onDone={() => setEditing(null)}
      />
    );
  }

  const { items } = addresses.data;
  return (
    <>
      <div className="flex items-center justify-between gap-4">
        <h1 className="text-2xl font-bold">Addresses</h1>
        {items.length > 0 && <Button onClick={() => setEditing('new')}>Add address</Button>}
      </div>
      {items.length === 0 ? (
        <div className="mt-6">
          <p className="text-muted-foreground">Add the place where you want your deliveries.</p>
          <Button className="mt-5" onClick={() => setEditing('new')}>
            Add address
          </Button>
        </div>
      ) : (
        <ul className="mt-6 divide-y divide-border border-y border-border">
          {items.map((address) => (
            <li key={address.id} className="py-5">
              <div className="flex items-baseline justify-between gap-3">
                <h2 className="font-semibold">{address.recipientName}</h2>
                {address.isDefault && (
                  <span className="text-sm font-medium text-primary">Default</span>
                )}
              </div>
              <p className="mt-1 break-words text-muted-foreground">
                {[address.line1, address.line2, address.landmark, address.city]
                  .filter(Boolean)
                  .join(', ')}{' '}
                {address.pincode}
              </p>
              <p className="text-muted-foreground">{address.phone}</p>
              <ServedLabel pincode={address.pincode} />
              <div className="mt-2 flex gap-5">
                <Button
                  variant="ghost"
                  className="px-0"
                  aria-label={`Edit address for ${address.recipientName}, ${address.line1}`}
                  onClick={() => setEditing(address)}
                >
                  Edit
                </Button>
                <Button
                  variant="ghost"
                  className="px-0 text-destructive"
                  aria-label={`Delete address for ${address.recipientName}, ${address.line1}`}
                  onClick={() => setDeleting(address)}
                >
                  Delete
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}
      {deleting && <DeleteDialog address={deleting} onClose={() => setDeleting(null)} />}
    </>
  );
}

function ServedLabel({ pincode }: { pincode: string }) {
  const { data } = useServed(pincode);
  if (!data) return null;
  return (
    <p className={cn('mt-1 text-sm font-medium', data.served ? 'text-primary' : 'text-warning')}>
      {data.served ? 'We deliver here' : 'We do not deliver here yet'}
    </p>
  );
}

function DeleteDialog({ address, onClose }: { address: Address; onClose: () => void }) {
  const queryClient = useQueryClient();
  const remove = useMutation({
    mutationFn: () => apiSend('DELETE', `/me/addresses/${address.id}`),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: addressesKey });
      onClose();
    },
  });
  return (
    <Dialog title="Delete this address?" onClose={onClose}>
      <p className="text-muted-foreground">
        {address.line1}, {address.city} {address.pincode}
      </p>
      {remove.isError && <Notice kind="error">{messageOf(remove.error)}</Notice>}
      <div className="mt-6 flex justify-end gap-3">
        <Button variant="outline" onClick={onClose}>
          Keep address
        </Button>
        <Button variant="destructive" disabled={remove.isPending} onClick={() => remove.mutate()}>
          Delete address
        </Button>
      </div>
    </Dialog>
  );
}

export function AddressForm({
  address,
  isFirst,
  onDone,
}: {
  address: Address | null;
  isFirst: boolean;
  /** Gets the saved address, or nothing when the customer cancelled. */
  onDone: (saved?: Address) => void;
}) {
  const customer = useCustomer();
  const queryClient = useQueryClient();
  const form = useForm(
    addressInputSchema,
    async (values) => {
      const saved = addressSchema.parse(
        address
          ? await apiSend('PATCH', `/me/addresses/${address.id}`, values)
          : await apiSend('POST', '/me/addresses', values),
      );
      await queryClient.invalidateQueries({ queryKey: addressesKey });
      onDone(saved);
    },
    (values) => ({ ...values, isDefault: values.isDefault === 'on' }),
  );
  const { errors } = form;

  return (
    <>
      <h1 className="text-2xl font-bold">{address ? 'Edit address' : 'Add address'}</h1>
      <form {...form.formProps} className="mt-6 space-y-5">
        {form.formError && <Notice kind="error">{form.formError}</Notice>}
        <TextField
          label="Recipient name"
          name="recipientName"
          autoComplete="name"
          defaultValue={address?.recipientName ?? customer.name}
          error={errors.recipientName}
        />
        <TextField
          label="Mobile number"
          name="phone"
          type="tel"
          autoComplete="tel"
          defaultValue={address?.phone ?? customer.phone ?? ''}
          error={errors.phone}
        />
        <TextField
          label="Flat, house or building"
          name="line1"
          autoComplete="address-line1"
          defaultValue={address?.line1}
          error={errors.line1}
        />
        <TextField
          label="Street or area (optional)"
          name="line2"
          autoComplete="address-line2"
          defaultValue={address?.line2 ?? ''}
          error={errors.line2}
        />
        <TextField
          label="Landmark (optional)"
          name="landmark"
          defaultValue={address?.landmark ?? ''}
          error={errors.landmark}
        />
        <div className="grid gap-5 sm:grid-cols-2">
          <TextField
            label="City"
            name="city"
            autoComplete="address-level2"
            defaultValue={address?.city}
            error={errors.city}
          />
          <TextField
            label="Pincode"
            name="pincode"
            inputMode="numeric"
            autoComplete="postal-code"
            maxLength={6}
            defaultValue={address?.pincode}
            error={errors.pincode}
          />
        </div>
        <TextAreaField
          label="Delivery notes (optional)"
          name="deliveryNotes"
          defaultValue={address?.deliveryNotes ?? ''}
          error={errors.deliveryNotes}
        />
        {!isFirst && !address?.isDefault && (
          <CheckboxField name="isDefault" label="Use as my default address" />
        )}
        <div className="flex gap-3">
          <Button type="submit" disabled={form.isSubmitting}>
            {form.isSubmitting ? 'Saving' : 'Save address'}
          </Button>
          <Button variant="outline" onClick={() => onDone()}>
            Cancel
          </Button>
        </div>
      </form>
    </>
  );
}
