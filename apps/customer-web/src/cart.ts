import { cartItemSchema, quoteSchema, type CartItem } from '@freshfactory/contracts';
import { apiSend } from '@freshfactory/ui';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useSyncExternalStore } from 'react';
import { z } from 'zod';

// The cart holds only pack sizes and quantities. Prices always come from the server.
const STORAGE_KEY = 'ff-cart';
const listeners = new Set<() => void>();
let items = readStored();

function readStored(): CartItem[] {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '[]');
    return z.array(cartItemSchema).safeParse(stored).data ?? [];
  } catch {
    return []; // Storage can be blocked in private browsing.
  }
}

function save(next: CartItem[]): void {
  items = next;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // It still works until the page is closed.
  }
  for (const listener of listeners) listener();
}

// Keeps two open tabs showing the same cart.
window.addEventListener('storage', (event) => {
  if (event.key !== STORAGE_KEY) return;
  items = readStored();
  for (const listener of listeners) listener();
});

export const useCart = () =>
  useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => items,
  );

export function setQuantity(packId: string, quantity: number): void {
  if (quantity < 1) save(items.filter((item) => item.packId !== packId));
  else if (items.some((item) => item.packId === packId)) {
    save(items.map((item) => (item.packId === packId ? { packId, quantity } : item)));
  } else save([...items, { packId, quantity }]);
}

export function addToCart(added: CartItem[]): void {
  for (const { packId, quantity } of added) {
    const current = items.find((item) => item.packId === packId)?.quantity ?? 0;
    setQuantity(packId, current + quantity);
  }
}

export const clearCart = () => save([]);

/** Prices the cart. With a date, it also checks what is left for that day. */
export const useQuote = (cart: CartItem[], date?: string) =>
  useQuery({
    queryKey: ['quote', cart, date],
    enabled: cart.length > 0,
    placeholderData: keepPreviousData,
    queryFn: async () =>
      quoteSchema.parse(await apiSend('POST', '/cart/quote', { items: cart, date })),
  });
