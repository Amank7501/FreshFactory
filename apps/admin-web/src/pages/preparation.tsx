import {
  addDays,
  businessDate,
  formatDate,
  formatMinutes,
  formatQuantity,
  hasPermission,
  preparationSchema,
} from '@freshfactory/contracts';
import { apiGet, Button, LoadError, Loading, TextField } from '@freshfactory/ui';
import { useQuery } from '@tanstack/react-query';
import { Link, useSearchParams } from 'react-router';
import { FillOrders, SlotPacks } from '../pack-links.js';
import { useStaff } from '../session.js';

export function PreparationPage() {
  const { role } = useStaff();
  const [params, setParams] = useSearchParams();
  const date = params.get('date') || addDays(businessDate(new Date()), 1);
  const list = useQuery({
    queryKey: ['orders', 'preparation', date],
    queryFn: ({ signal }) =>
      apiGet(`/admin/preparation?date=${encodeURIComponent(date)}`, preparationSchema, signal),
  });
  return (
    <>
      <Link to="/orders" className="text-sm font-semibold text-primary underline print:hidden">
        All orders
      </Link>
      <h1 className="mt-3 text-2xl font-bold">
        To prepare{list.data && ` for ${formatDate(list.data.date)}`}
      </h1>
      <div className="mt-6 flex flex-wrap items-end gap-3 print:hidden">
        <TextField
          label="Delivery date"
          type="date"
          value={date}
          onChange={(event) => event.target.value && setParams({ date: event.target.value })}
        />
        <Button variant="outline" onClick={() => window.print()}>
          Print
        </Button>
      </div>
      {hasPermission(role, 'batches.link') && (list.data?.slots.length ?? 0) > 0 && (
        <FillOrders key={date} date={date} />
      )}
      {list.isPending && <Loading />}
      {list.isError && <LoadError error={list.error} onRetry={() => void list.refetch()} />}
      {list.data?.slots.length === 0 && (
        <p className="mt-6 text-muted-foreground">No paid orders for this date.</p>
      )}
      {list.data?.slots.map((slot) => (
        <section
          key={slot.slotId}
          className="mt-8 max-w-2xl break-inside-avoid"
          aria-labelledby={`slot-${slot.slotId}`}
        >
          <div className="flex flex-wrap items-baseline justify-between gap-x-4">
            <h2 id={`slot-${slot.slotId}`} className="text-lg font-semibold">
              {slot.zoneName}, {slot.slotName}
            </h2>
            <Link
              to={`/orders?${new URLSearchParams({ date, slotId: slot.slotId })}`}
              className="text-sm font-semibold text-primary underline print:hidden"
            >
              {slot.orders === 1 ? '1 order' : `${slot.orders} orders`}
            </Link>
          </div>
          <p className="text-muted-foreground">
            {formatMinutes(slot.startMinute)} to {formatMinutes(slot.endMinute)}.{' '}
            {slot.isFinal ? 'Orders are closed.' : 'Still open, so these numbers can change.'}
          </p>
          <table className="mt-3 w-full text-left">
            <thead className="border-b border-border text-sm text-muted-foreground">
              <tr>
                <th className="py-2 font-medium">Item</th>
                <th className="w-24 py-2 text-right font-medium">Total</th>
                <th className="w-24 py-2 text-right font-medium">Left to pack</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {slot.items.map((item) => (
                <tr key={item.packId}>
                  <td className="py-2">
                    {item.name}, {formatQuantity(item.size, item.unit)}
                  </td>
                  <td className="py-2 text-right tabular-nums">{item.total}</td>
                  <td className="py-2 text-right font-semibold tabular-nums">{item.left}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {hasPermission(role, 'batches.link') && <SlotPacks date={date} slot={slot} />}
        </section>
      ))}
    </>
  );
}
