import type { SlotReason } from '@freshfactory/contracts';

export const slotReasonText: Record<SlotReason, string> = {
  NOT_THAT_DAY: 'No delivery on this day',
  CLOSED: 'Closed on this date',
  CUTOFF_PASSED: 'Orders have closed',
  FULL: 'Full',
};
