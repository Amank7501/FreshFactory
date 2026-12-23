import { formatPaise } from '@freshfactory/contracts';

export function Totals({
  subtotalPaise,
  deliveryFeePaise,
  totalPaise,
}: {
  subtotalPaise: number;
  deliveryFeePaise: number;
  totalPaise: number;
}) {
  return (
    <dl className="space-y-1 border-t border-border pt-4">
      <div className="flex justify-between text-muted-foreground">
        <dt>Items</dt>
        <dd>{formatPaise(subtotalPaise)}</dd>
      </div>
      <div className="flex justify-between text-muted-foreground">
        <dt>Delivery</dt>
        <dd>{deliveryFeePaise === 0 ? 'Free' : formatPaise(deliveryFeePaise)}</dd>
      </div>
      <div className="flex justify-between text-lg font-semibold">
        <dt>Total</dt>
        <dd>{formatPaise(totalPaise)}</dd>
      </div>
    </dl>
  );
}
