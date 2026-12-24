import { formatDate, orderStatusLabels, type TraceOrder } from '@freshfactory/contracts';
import { Link } from 'react-router';
import { Cell, DataTable } from './data-table.js';

/** Customers are left out for roles that may not see them, and then the numbers are not links. */
export function AffectedOrders({ orders, empty }: { orders: TraceOrder[]; empty: string }) {
  if (orders.length === 0) return <p className="text-muted-foreground">{empty}</p>;
  const hasCustomers = orders.some((order) => order.customer);
  return (
    <DataTable
      columns={['Order', 'Delivery', 'Status', '>Packs', ...(hasCustomers ? ['Customer'] : [])]}
    >
      {orders.map(({ id, number, date, status, packs, customer }) => (
        <tr key={id}>
          <Cell>
            {customer ? (
              <Link to={`/orders/${id}`} className="font-semibold text-primary underline">
                {number}
              </Link>
            ) : (
              number
            )}
          </Cell>
          <Cell>{formatDate(date)}</Cell>
          <Cell>{orderStatusLabels[status]}</Cell>
          <Cell isNumber>{packs}</Cell>
          {customer && (
            <Cell>
              {customer.name}
              {customer.phone && (
                <a href={`tel:${customer.phone}`} className="block text-primary underline">
                  {customer.phone}
                </a>
              )}
              <span className="block text-muted-foreground">{customer.email}</span>
            </Cell>
          )}
        </tr>
      ))}
    </DataTable>
  );
}
