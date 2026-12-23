import { businessDate } from './business-time.js';
import type { OrderStatus } from './orders.js';

/** The steps staff move a paid order through, in order. */
export const preparationSteps = ['CONFIRMED', 'PREPARING', 'PACKED', 'DELIVERED'] as const;
export type PreparationStep = (typeof preparationSteps)[number];

const positionOf = (status: OrderStatus) => (preparationSteps as readonly string[]).indexOf(status);

export function nextStep(status: OrderStatus): PreparationStep | null {
  const at = positionOf(status);
  return at < 0 ? null : (preparationSteps[at + 1] ?? null);
}

export function previousStep(status: OrderStatus): PreparationStep | null {
  return preparationSteps[positionOf(status) - 1] ?? null;
}

/** Returns why an order cannot move to its next step yet, or null when it can. */
export function stepProblem(
  order: { status: OrderStatus; cutoffAt: string | Date; date: string },
  now: Date,
): string | null {
  const next = nextStep(order.status);
  if (!next) return 'This order has no next step.';
  // Until the cutoff the customer can still cancel, so work would be wasted.
  if (next === 'PREPARING' && now < new Date(order.cutoffAt)) {
    return 'Preparation starts after the cutoff.';
  }
  if (next === 'DELIVERED' && businessDate(now) < order.date) {
    return 'It is not the delivery date yet.';
  }
  return null;
}

/** Orders that staff can still stop. A delivered order is handled through a ticket instead. */
export const isCancellable = (status: OrderStatus) =>
  ['AWAITING_PAYMENT', 'CONFIRMED', 'PREPARING', 'PACKED'].includes(status);

/** Replacements make sense only once the original has been packed. */
export const isReplaceable = (status: OrderStatus) => status === 'PACKED' || status === 'DELIVERED';
