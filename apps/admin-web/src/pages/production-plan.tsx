import { formatDate, formatQuantity, productionPlanSchema } from '@freshfactory/contracts';
import { apiGet, LoadError, Loading } from '@freshfactory/ui';
import { useQuery } from '@tanstack/react-query';
import { Cell, DataTable } from '../data-table.js';
import { litres } from '../milk.js';
import { Section } from '../section.js';
import { StockHeading } from '../stock.js';

export function ProductionPlanPage() {
  const query = useQuery({
    queryKey: ['batches', 'stock', 'plan'],
    queryFn: ({ signal }) => apiGet('/admin/stock/plan', productionPlanSchema, signal),
  });
  if (query.isPending) return <Loading />;
  if (query.isError) return <LoadError error={query.error} onRetry={() => void query.refetch()} />;
  const { dates, packs, milk, materials } = query.data;
  return (
    <>
      <StockHeading current="/stock/plan" />
      <p className="mt-4 max-w-2xl text-muted-foreground">
        Orders and plans until {formatDate(dates.at(-1)!)}, compared with free packs. New orders can
        still come in.
      </p>
      <div className="mt-8 space-y-10">
        <Section title="Packs to make">
          {packs.length === 0 ? (
            <p className="text-muted-foreground">Nothing is ordered for these days.</p>
          ) : (
            <DataTable
              columns={[
                'Product',
                ...dates.map((date) => `>${formatDate(date)}`),
                '>Free',
                '>Waiting for release',
                '>To make',
              ]}
            >
              {packs.map((pack) => (
                <tr key={pack.packId}>
                  <Cell>
                    {pack.name}, {formatQuantity(pack.size, pack.unit)}
                  </Cell>
                  {pack.days.map(({ needed, missing }, index) => (
                    <Cell key={dates[index]} isNumber>
                      {needed}
                      {missing > 0 && (
                        <span className="block text-xs text-destructive">{missing} missing</span>
                      )}
                    </Cell>
                  ))}
                  <Cell isNumber>{pack.free}</Cell>
                  <Cell isNumber>{pack.waiting}</Cell>
                  <Cell isNumber>
                    <strong>{pack.toMake}</strong>
                  </Cell>
                </tr>
              ))}
            </DataTable>
          )}
        </Section>
        {packs.some((pack) => pack.toMake > 0) && (
          <Section title="Needed to make them">
            <DataTable columns={['Item', '>Needed', '>Left', '>Still missing']}>
              <tr>
                <Cell>Milk, with the usual buffer</Cell>
                <Cell isNumber>{litres(milk.needed)}</Cell>
                <Cell isNumber>{litres(milk.left)}</Cell>
                <Cell isNumber>{litres(Math.max(0, milk.needed - milk.left))}</Cell>
              </tr>
              {materials.map(({ id, name, unit, needed, left }) => (
                <tr key={id}>
                  <Cell>{name}</Cell>
                  <Cell isNumber>{formatQuantity(needed, unit)}</Cell>
                  <Cell isNumber>{formatQuantity(left, unit)}</Cell>
                  <Cell isNumber>{formatQuantity(Math.max(0, needed - left), unit)}</Cell>
                </tr>
              ))}
            </DataTable>
            {milk.unknown.length > 0 && (
              <p className="mt-2 text-destructive">
                Not counted, because the milk they need is not set: {milk.unknown.join(', ')}.
              </p>
            )}
          </Section>
        )}
      </div>
    </>
  );
}
