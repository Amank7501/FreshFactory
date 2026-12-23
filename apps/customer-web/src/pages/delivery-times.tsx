import {
  formatDate,
  formatInstant,
  formatMinutes,
  type DeliveryOptions,
  type SlotReason,
} from '@freshfactory/contracts';
import { cn, LoadError, Loading, Notice } from '@freshfactory/ui';
import { useDeliveryOptions, usePincode } from '../delivery-place.js';
import { PincodeCheck } from '../pincode-check.js';

const reasonText: Record<SlotReason, string> = {
  NOT_THAT_DAY: 'No delivery on this day',
  CLOSED: 'Closed on this date',
  CUTOFF_PASSED: 'Orders have closed',
  FULL: 'Full',
};

export function DeliveryTimesPage() {
  const pincode = usePincode();
  const options = useDeliveryOptions(pincode);
  return (
    <>
      <h1 className="text-2xl font-bold">Delivery times</h1>
      <div className="my-6 border-y border-border py-5">
        <PincodeCheck showTimesLink={false} />
      </div>
      {pincode && options.isPending && <Loading />}
      {options.isError && (
        <LoadError error={options.error} onRetry={() => void options.refetch()} />
      )}
      {options.data?.served && <Dates dates={options.data.dates} />}
    </>
  );
}

function Dates({ dates }: { dates: DeliveryOptions['dates'] }) {
  if (dates.every((day) => day.slots.length === 0)) {
    return <Notice>There are no delivery times for this area yet.</Notice>;
  }
  return (
    <ol className="space-y-6">
      {dates.map((day) => (
        <li key={day.date}>
          <h2 className="font-semibold">{formatDate(day.date)}</h2>
          <ul className="mt-1 divide-y divide-border border-y border-border">
            {day.slots.map((slot) => (
              <li
                key={slot.id}
                className="flex flex-wrap items-baseline justify-between gap-x-4 py-3"
              >
                <span className={cn(slot.reason && 'text-muted-foreground')}>
                  {slot.name}, {formatMinutes(slot.startMinute)} to {formatMinutes(slot.endMinute)}
                </span>
                {slot.reason ? (
                  <span className="text-sm text-muted-foreground">{reasonText[slot.reason]}</span>
                ) : (
                  <span className="text-sm font-medium text-primary">
                    Open until {formatInstant(slot.cutoffAt)}
                  </span>
                )}
              </li>
            ))}
          </ul>
        </li>
      ))}
    </ol>
  );
}
