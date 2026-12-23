import { formatPaise, type Refund } from '@freshfactory/contracts';

export function RefundLines({ refunds }: { refunds: Refund[] }) {
  return refunds.map((refund) => (
    <span key={refund.id} className="block">
      {refund.toBalance
        ? `We returned ${formatPaise(refund.amountPaise)} to your balance.`
        : refund.status === 'COMPLETED'
          ? `We returned ${formatPaise(refund.amountPaise)}. Your bank may take a few days to show it.`
          : `Your refund of ${formatPaise(refund.amountPaise)} is on its way.`}
    </span>
  ));
}
