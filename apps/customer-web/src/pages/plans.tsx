import {
  formatDate,
  formatPaise,
  formatQuantity,
  formatWeekdays,
  listOf,
  subscriptionSummarySchema,
  type SubscriptionSummary,
} from '@freshfactory/contracts';
import { apiGet, buttonVariants, LoadError, Loading } from '@freshfactory/ui';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import { useBalance } from '../balance.js';

export function PlansPage() {
  const balance = useBalance();
  const plans = useQuery({
    queryKey: ['plans'],
    queryFn: ({ signal }) => apiGet('/subscriptions', listOf(subscriptionSummarySchema), signal),
  });
  if (plans.isPending) return <Loading />;
  if (plans.isError) {
    return <LoadError error={plans.error} onRetry={() => void plans.refetch()} />;
  }
  const { items } = plans.data;
  return (
    <>
      <div className="flex items-center justify-between gap-4">
        <h1 className="text-2xl font-bold">Plans</h1>
        <Link to="/balance" className="font-semibold text-primary underline">
          Balance{balance.data && ` ${formatPaise(balance.data.balancePaise)}`}
        </Link>
      </div>
      {items.length === 0 && (
        <div className="mt-4">
          <p className="text-muted-foreground">
            Get milk and more on the days you choose. Open a product to start a plan.
          </p>
          <Link to="/" className={`${buttonVariants()} mt-5`}>
            See products
          </Link>
        </div>
      )}
      <ul className="mt-4 divide-y divide-border">
        {items.map((plan) => (
          <li key={plan.id}>
            <Link to={`/plans/${plan.id}`} className="group block py-4">
              <span className="block font-semibold group-hover:underline">
                {plan.quantity} x {plan.product.name},{' '}
                {formatQuantity(plan.product.size, plan.product.unit)}
              </span>
              <span className="flex flex-wrap justify-between gap-x-4 text-muted-foreground">
                <span>{formatWeekdays(plan.weekdays)}</span>
                <span>{describe(plan)}</span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </>
  );
}

function describe({ status, nextDate, resumeOn }: SubscriptionSummary): string {
  if (status === 'PAUSED') return 'Paused';
  if (nextDate) return `Next: ${formatDate(nextDate)}`;
  if (status === 'CANCELLED') return 'Cancelled';
  return resumeOn ? `Paused until ${formatDate(resumeOn)}` : 'No delivery planned yet';
}
