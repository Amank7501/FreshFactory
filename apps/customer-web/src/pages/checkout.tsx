import {
  addressSchema,
  formatDate,
  formatInstant,
  formatMinutes,
  formatPaise,
  formatQuantity,
  lineProblemLabels,
  listOf,
  orderSchema,
  type Address,
  type DeliveryOptions,
} from '@freshfactory/contracts';
import { apiGet, apiSend, Button, LoadError, Loading, messageOf, Notice } from '@freshfactory/ui';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { Link, Navigate, useNavigate } from 'react-router';
import { useCart, useQuote } from '../cart.js';
import { useDeliveryOptions } from '../delivery-place.js';
import { slotReasonText } from '../slot-reasons.js';
import { Totals } from '../totals.js';
import { AddressForm, addressesKey } from './addresses.js';

interface Choice {
  date: string;
  slotId: string;
}

export function CheckoutPage() {
  const cart = useCart();
  const addresses = useQuery({
    queryKey: addressesKey,
    queryFn: ({ signal }) => apiGet('/me/addresses', listOf(addressSchema), signal),
  });
  const [addressId, setAddressId] = useState<string | null>(null);
  const [isAdding, setIsAdding] = useState(false);
  const [choice, setChoice] = useState<Choice | null>(null);

  const items = addresses.data?.items ?? [];
  const address = items.find((a) => a.id === addressId) ?? items.find((a) => a.isDefault);
  const options = useDeliveryOptions(address?.pincode ?? null);
  // A chosen time can close while the page is open.
  const slot = options.data?.dates
    .find((d) => d.date === choice?.date)
    ?.slots.find((s) => s.id === choice?.slotId && !s.reason);

  if (cart.length === 0) return <Navigate to="/cart" replace />;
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
          if (saved) {
            setAddressId(saved.id);
            setChoice(null);
          }
          setIsAdding(false);
        }}
      />
    );
  }
  return (
    <>
      <h1 className="text-2xl font-bold">Checkout</h1>
      <AddressChoice
        addresses={items}
        chosen={address}
        onChoose={(id) => {
          setAddressId(id);
          setChoice(null);
        }}
        onAdd={() => setIsAdding(true)}
      />
      <section className="mt-8" aria-labelledby="time-heading">
        <h2 id="time-heading" className="text-lg font-semibold">
          Delivery time
        </h2>
        {options.isPending && <Loading />}
        {options.isError && (
          <LoadError error={options.error} onRetry={() => void options.refetch()} />
        )}
        {options.data && !options.data.served && (
          <div className="mt-3">
            <Notice kind="error">
              We do not deliver to {address.pincode} yet. Choose another address.
            </Notice>
          </div>
        )}
        {options.data?.served && (
          <TimeChoice
            dates={options.data.dates}
            chosen={slot ? choice : null}
            onChoose={setChoice}
          />
        )}
      </section>
      <Review
        addressId={address.id}
        choice={slot ? choice : null}
        cutoffAt={slot?.cutoffAt ?? null}
      />
    </>
  );
}

function AddressChoice({
  addresses,
  chosen,
  onChoose,
  onAdd,
}: {
  addresses: Address[];
  chosen: Address;
  onChoose: (id: string) => void;
  onAdd: () => void;
}) {
  return (
    <fieldset className="mt-6">
      <legend className="text-lg font-semibold">Deliver to</legend>
      <div className="mt-2 divide-y divide-border border-y border-border">
        {addresses.map((address) => (
          <label key={address.id} className="flex min-h-11 cursor-pointer gap-3 py-3">
            <input
              type="radio"
              name="address"
              className="mt-0.5 size-5 shrink-0 accent-primary"
              checked={address.id === chosen.id}
              onChange={() => onChoose(address.id)}
            />
            <span>
              <span className="block font-medium">{address.recipientName}</span>
              <span className="text-muted-foreground">
                {address.line1}, {address.city} {address.pincode}
              </span>
            </span>
          </label>
        ))}
      </div>
      <Button variant="ghost" className="px-0" onClick={onAdd}>
        Add another address
      </Button>
    </fieldset>
  );
}

function TimeChoice({
  dates,
  chosen,
  onChoose,
}: {
  dates: DeliveryOptions['dates'];
  chosen: Choice | null;
  onChoose: (choice: Choice) => void;
}) {
  if (dates.every((day) => day.slots.length === 0)) {
    return <p className="mt-2 text-muted-foreground">There are no delivery times here yet.</p>;
  }
  return (
    <div role="radiogroup" aria-labelledby="time-heading" className="mt-2 divide-y divide-border">
      {dates.map(({ date, slots }) => (
        <div key={date} className="grid grid-cols-[6.5rem_1fr] py-1">
          <p className="py-2.5 font-medium">{formatDate(date)}</p>
          <div>
            {slots.map((slot) => {
              const time = `${slot.name}, ${formatMinutes(slot.startMinute)} to ${formatMinutes(slot.endMinute)}`;
              if (slot.reason) {
                return (
                  <p key={slot.id} className="py-2.5 text-muted-foreground">
                    {slot.name}: {slotReasonText[slot.reason]}
                  </p>
                );
              }
              return (
                <label key={slot.id} className="flex min-h-11 cursor-pointer items-center gap-3">
                  <input
                    type="radio"
                    name="slot"
                    aria-label={`${formatDate(date)}, ${time}`}
                    className="size-5 shrink-0 accent-primary"
                    checked={chosen?.date === date && chosen.slotId === slot.id}
                    onChange={() => onChoose({ date, slotId: slot.id })}
                  />
                  {time}
                </label>
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );
}

function Review({
  addressId,
  choice,
  cutoffAt,
}: {
  addressId: string;
  choice: Choice | null;
  cutoffAt: string | null;
}) {
  const cart = useCart();
  const quote = useQuote(cart, choice?.date);
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const checkout = useRef({ content: '', key: '' });

  const place = useMutation({
    mutationFn: async () => {
      const content = {
        items: cart,
        addressId,
        ...choice,
        expectedTotalPaise: quote.data!.totalPaise,
      };
      // The same choices keep the same key, so pressing Pay again cannot make a second order.
      const text = JSON.stringify(content);
      if (checkout.current.content !== text) {
        checkout.current = { content: text, key: crypto.randomUUID() };
      }
      const body = { ...content, checkoutKey: checkout.current.key };
      return orderSchema.parse(await apiSend('POST', '/orders', body));
    },
    onSuccess: async (order) => {
      queryClient.setQueryData(['orders', order.id], order);
      void queryClient.invalidateQueries({ queryKey: ['orders'], exact: true });
      await navigate(`/orders/${order.id}`, { replace: true, state: { justPlaced: true } });
    },
    onError: () => {
      void quote.refetch();
      void queryClient.invalidateQueries({ queryKey: ['delivery-options'] });
    },
  });

  if (quote.isPending) return <Loading />;
  if (quote.isError) return <LoadError error={quote.error} onRetry={() => void quote.refetch()} />;
  const { lines, canOrder, totalPaise } = quote.data;
  return (
    <section className="mt-8" aria-labelledby="review-heading">
      <div className="flex items-baseline justify-between">
        <h2 id="review-heading" className="text-lg font-semibold">
          Your order
        </h2>
        <Link to="/cart" className="font-semibold text-primary underline">
          Edit cart
        </Link>
      </div>
      <ul className="my-3 space-y-2">
        {lines.map(({ packId, quantity, product, totalPaise: lineTotal, problem }) => (
          <li key={packId}>
            <div className="flex justify-between gap-4">
              <span>
                {quantity} x{' '}
                {product
                  ? `${product.name}, ${formatQuantity(product.size, product.unit)}`
                  : 'An item'}
              </span>
              <span>{formatPaise(lineTotal)}</span>
            </div>
            {problem && (
              <p className="text-sm font-medium text-destructive">{lineProblemLabels[problem]}</p>
            )}
          </li>
        ))}
      </ul>
      <Totals {...quote.data} />
      <div className="mt-6 space-y-4">
        {place.isError && <Notice kind="error">{messageOf(place.error)}</Notice>}
        <Button
          className="w-full"
          disabled={!choice || !canOrder || quote.isFetching || place.isPending}
          onClick={() => place.mutate()}
        >
          {place.isPending ? 'Placing your order' : `Pay ${formatPaise(totalPaise)}`}
        </Button>
        <p className="text-sm text-muted-foreground">
          {cutoffAt
            ? `You can cancel for a full refund until ${formatInstant(cutoffAt)}. To change an order, cancel it and order again.`
            : 'Choose a delivery time to continue.'}
        </p>
        <Link to="/" className="font-semibold text-primary underline">
          Keep shopping
        </Link>
      </div>
    </section>
  );
}
