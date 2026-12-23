import {
  addDays,
  businessDate,
  isPlanDate,
  slotCutoff,
  weekdayOf,
  type PlanProblem,
} from '@freshfactory/contracts';
import type { Transaction } from '../audit/audit.service.js';
import { fromDateColumn, toDateColumn } from '../common/dates.js';
import type { Subscription } from '../generated/prisma/client.js';
import {
  bookedPlaces,
  dayKey,
  lockProducts,
  lockZone,
  withinDailyLimits,
} from '../orders/capacity.js';

// Every function here runs inside a transaction that already holds the customer's lock.

/** How long a delivery without a place waits before looking for one again. */
const RETRY_MS = 15 * 60_000;

/** The price in force at a moment, or null when the pack cannot be bought. */
export async function packPrice(
  tx: Transaction,
  variantId: string,
  at: Date,
): Promise<number | null> {
  const variant = await tx.productVariant.findFirst({
    where: {
      id: variantId,
      active: true,
      product: { status: 'PUBLISHED', category: { active: true } },
    },
    select: {
      prices: { where: { startsAt: { lte: at } }, orderBy: { startsAt: 'desc' }, take: 1 },
    },
  });
  return variant?.prices[0]?.pricePaise ?? null;
}

/** Nobody else can take the same places until this transaction ends. */
export async function lockPlaces(
  tx: Transaction,
  { slotId, variantId }: { slotId: string; variantId: string },
): Promise<void> {
  const { zoneId } = await tx.deliverySlot.findUniqueOrThrow({ where: { id: slotId } });
  const { productId } = await tx.productVariant.findUniqueOrThrow({ where: { id: variantId } });
  await lockZone(tx, zoneId);
  await lockProducts(tx, [productId]);
}

interface Wanted {
  variantId: string;
  quantity: number;
  slotId: string;
  /** Null only when a finished plan's address was deleted. */
  addressId: string | null;
  date: string;
}

/** Returns why a delivery cannot be made, or null. A place that is already held stays held. */
export async function findProblem(
  tx: Transaction,
  { variantId, quantity, slotId, addressId, date }: Wanted,
  now: Date,
  options: { isHeld?: boolean; exceptId?: string } = {},
): Promise<PlanProblem | null> {
  if ((await packPrice(tx, variantId, now)) === null) return 'UNAVAILABLE';

  const onDate = { where: { date: toDateColumn(date) } };
  const slot = await tx.deliverySlot.findUniqueOrThrow({
    where: { id: slotId },
    include: { zone: true, exceptions: onDate },
  });
  if (!addressId) return 'NOT_SERVED';
  const { pincode } = await tx.address.findUniqueOrThrow({ where: { id: addressId } });
  const area = await tx.zonePincode.findUnique({ where: { pincode } });
  if (area?.zoneId !== slot.zoneId || !slot.zone.active) return 'NOT_SERVED';
  const [exception] = slot.exceptions;
  if (!slot.active || exception?.closed || !slot.weekdays.includes(weekdayOf(date))) {
    return 'CLOSED';
  }

  const { productId, size, product } = await tx.productVariant.findUniqueOrThrow({
    where: { id: variantId },
    include: { product: { include: { dateLimits: onDate } } },
  });
  // A limit of 0 for a date means the product is not made that day.
  if ((product.dateLimits[0]?.limit ?? product.dailyLimit) === 0) return 'UNAVAILABLE';
  if (options.isHeld) return null;

  const booked = await bookedPlaces(tx, [slotId], [date], now, options.exceptId);
  const capacity = exception?.capacity ?? slot.capacity;
  if ((booked.get(dayKey(slotId, date)) ?? 0) >= capacity) return 'FULL';
  const fits = await withinDailyLimits(
    tx,
    [{ productId, size, quantity }],
    date,
    now,
    options.exceptId,
  );
  return fits ? null : 'NOT_ENOUGH';
}

export const retryAfter = (problem: PlanProblem | null, now: Date) => ({
  problem,
  retryAt: problem ? new Date(now.getTime() + RETRY_MS) : null,
});

/** A customer's choices for single dates, kept when the rest of the plan changes. */
type OwnChoices = Map<string, { isSkipped: boolean; quantity: number | null }>;

/** Creates the deliveries that are missing, up to the last date customers can book. */
export async function extendPlan(
  tx: Transaction,
  plan: Subscription,
  now: Date,
  windowDays: number,
  choices: OwnChoices = new Map(),
): Promise<void> {
  if (plan.status !== 'ACTIVE') return;
  const today = businessDate(now);
  const lastDate = addDays(today, windowDays);
  await lockPlaces(tx, plan);
  const slot = await tx.deliverySlot.findUniqueOrThrow({ where: { id: plan.slotId } });
  const existing = await tx.subscriptionDelivery.findMany({
    where: { subscriptionId: plan.id, date: { gt: toDateColumn(today) } },
    select: { date: true },
  });
  const taken = new Set(existing.map((row) => fromDateColumn(row.date)));

  for (let date = addDays(today, 1); date <= lastDate; date = addDays(date, 1)) {
    const cutoffAt = slotCutoff(slot, date);
    if (taken.has(date) || cutoffAt <= now || !isPlanDate(toPlanDates(plan), date)) continue;
    const choice = choices.get(date);
    const quantity = choice?.quantity ?? plan.quantity;
    const { slotId, addressId, variantId } = plan;
    const problem = choice?.isSkipped
      ? null
      : await findProblem(tx, { variantId, quantity, slotId, addressId, date }, now);
    await tx.subscriptionDelivery.create({
      data: {
        subscriptionId: plan.id,
        date: toDateColumn(date),
        status: choice?.isSkipped ? 'SKIPPED' : 'PLANNED',
        quantity,
        isOwnQuantity: Boolean(choice?.quantity),
        slotId,
        addressId,
        cutoffAt,
        ...retryAfter(problem, now),
      },
    });
  }
  await tx.subscription.update({
    where: { id: plan.id },
    data: { plannedUntil: toDateColumn(lastDate) },
  });
}

/** Applies a changed plan to every date that can still change. Others stay as they were. */
export async function replan(
  tx: Transaction,
  plan: Subscription,
  now: Date,
  windowDays: number,
): Promise<void> {
  const slot = await tx.deliverySlot.findUniqueOrThrow({ where: { id: plan.slotId } });
  const rows = await tx.subscriptionDelivery.findMany({
    where: {
      subscriptionId: plan.id,
      cutoffAt: { gt: now },
      status: { in: ['PLANNED', 'SKIPPED'] },
    },
  });
  const choices: OwnChoices = new Map();
  for (const row of rows) {
    const date = fromDateColumn(row.date);
    const isWanted = plan.status === 'ACTIVE' && isPlanDate(toPlanDates(plan), date);
    // The new time may already be closed for this date, and then the old one still applies.
    if (isWanted && slotCutoff(slot, date) <= now) continue;
    await tx.subscriptionDelivery.delete({ where: { id: row.id } });
    choices.set(date, {
      isSkipped: row.status === 'SKIPPED',
      quantity: row.isOwnQuantity ? row.quantity : null,
    });
  }
  await extendPlan(tx, plan, now, windowDays, choices);
}

const toPlanDates = (plan: Subscription) => ({
  weekdays: plan.weekdays,
  startDate: fromDateColumn(plan.startDate),
  pausedFrom: plan.pausedFrom && fromDateColumn(plan.pausedFrom),
  resumeOn: plan.resumeOn && fromDateColumn(plan.resumeOn),
});
