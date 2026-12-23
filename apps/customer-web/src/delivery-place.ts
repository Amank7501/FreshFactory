import {
  addressSchema,
  deliveryOptionsSchema,
  listOf,
  pincodeSchema,
  serviceabilitySchema,
} from '@freshfactory/contracts';
import { apiGet } from '@freshfactory/ui';
import { useQuery } from '@tanstack/react-query';
import { useSyncExternalStore } from 'react';
import { useMe } from './session.js';

const STORAGE_KEY = 'ff-pincode';
const listeners = new Set<() => void>();
let chosen = readStored();

function readStored(): string | null {
  try {
    return pincodeSchema.safeParse(localStorage.getItem(STORAGE_KEY)).data ?? null;
  } catch {
    return null; // Storage can be blocked in private browsing.
  }
}

/** Remembers the pincode on this device, so visitors do not enter it again. */
export function choosePincode(pincode: string): void {
  chosen = pincode;
  try {
    localStorage.setItem(STORAGE_KEY, pincode);
  } catch {
    // It still works until the page is closed.
  }
  for (const listener of listeners) listener();
}

/** The pincode typed on this device, or else the one in the customer's default address. */
export function usePincode(): string | null {
  const typed = useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => chosen,
  );
  const me = useMe();
  const addresses = useQuery({
    queryKey: ['addresses'],
    enabled: Boolean(me.data) && !typed,
    queryFn: ({ signal }) => apiGet('/me/addresses', listOf(addressSchema), signal),
  });
  const saved = me.data ? addresses.data : undefined;
  return typed ?? saved?.items.find((a) => a.isDefault)?.pincode ?? null;
}

export const useServed = (pincode: string | null) =>
  useQuery({
    queryKey: ['served', pincode],
    enabled: pincode !== null,
    queryFn: ({ signal }) =>
      apiGet(`/serviceability?pincode=${pincode}`, serviceabilitySchema, signal),
  });

export const useDeliveryOptions = (pincode: string | null) =>
  useQuery({
    queryKey: ['delivery-options', pincode],
    enabled: pincode !== null,
    // Slots close while the page is open, so the list is kept fresh.
    refetchInterval: 60_000,
    queryFn: ({ signal }) =>
      apiGet(`/delivery-options?pincode=${pincode}`, deliveryOptionsSchema, signal),
  });
