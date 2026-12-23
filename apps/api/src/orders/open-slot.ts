import { ConflictException } from '@nestjs/common';
import { addDays, businessDate, slotProblem } from '@freshfactory/contracts';
import type { Transaction } from '../audit/audit.service.js';
import { toDateColumn } from '../common/dates.js';
import { bookedPlaces, dayKey } from './capacity.js';

/** Finds a slot that can still take an order, or explains why not. Lock the area first. */
export async function findOpenSlot(
  tx: Transaction,
  pincode: string,
  { slotId, date }: { slotId: string; date: string },
  now: Date,
  windowDays: number,
) {
  const area = await tx.zonePincode.findUnique({ where: { pincode }, include: { zone: true } });
  if (!area?.zone.active) throw new ConflictException('We do not deliver to this address yet.');
  const slot = await tx.deliverySlot.findFirst({
    where: { id: slotId, zoneId: area.zoneId },
    include: { exceptions: { where: { date: toDateColumn(date) } } },
  });
  const today = businessDate(now);
  if (!slot || date <= today || date > addDays(today, windowDays)) {
    throw new ConflictException('Choose one of the delivery times shown.');
  }
  const booked = await bookedPlaces(tx, [slotId], [date], now);
  const problem = slotProblem({
    slot,
    exception: slot.exceptions[0],
    date,
    now,
    booked: booked.get(dayKey(slotId, date)) ?? 0,
  });
  if (problem === 'FULL') {
    throw new ConflictException('This delivery time is now full. Choose another one.');
  }
  if (problem) throw new ConflictException('This delivery time has closed. Choose another one.');
  return slot;
}
