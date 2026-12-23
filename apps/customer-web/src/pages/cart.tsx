import { formatPaise, formatQuantity, lineProblemLabels } from '@freshfactory/contracts';
import { Button, buttonVariants, LoadError, Loading, Notice } from '@freshfactory/ui';
import { Link } from 'react-router';
import { setQuantity, useCart, useQuote } from '../cart.js';
import { Quantity } from '../quantity.js';
import { usePublicConfig } from '../session.js';
import { Totals } from '../totals.js';

export function CartPage() {
  const cart = useCart();
  const quote = useQuote(cart);
  const config = usePublicConfig();

  if (cart.length === 0) {
    return (
      <>
        <h1 className="text-2xl font-bold">Cart</h1>
        <p className="mt-4 text-muted-foreground">Your cart is empty.</p>
        <Link to="/" className={`${buttonVariants()} mt-5`}>
          See products
        </Link>
      </>
    );
  }
  if (quote.isPending) return <Loading />;
  if (quote.isError) return <LoadError error={quote.error} onRetry={() => void quote.refetch()} />;

  const { lines, canOrder, minOrderPaise, subtotalPaise, maxQuantity } = quote.data;
  const canCheckOut = canOrder && config.data?.ordering === true;
  return (
    <>
      <h1 className="text-2xl font-bold">Cart</h1>
      <ul className="mt-4 divide-y divide-border">
        {cart.map(({ packId, quantity }) => {
          const line = lines.find((l) => l.packId === packId);
          if (!line) return null;
          const { product, problem } = line;
          if (!product) {
            return (
              <li key={packId} className="flex items-center justify-between py-4">
                <p>An item that is no longer available</p>
                <Button variant="ghost" className="px-0" onClick={() => setQuantity(packId, 0)}>
                  Remove
                </Button>
              </li>
            );
          }
          const size = formatQuantity(product.size, product.unit);
          return (
            <li key={packId} className="py-4">
              <div className="flex justify-between gap-4">
                <Link to={`/products/${product.slug}`} className="font-semibold hover:underline">
                  {product.name}, {size}
                </Link>
                <p className="font-semibold">{formatPaise(product.pricePaise * quantity)}</p>
              </div>
              <div className="mt-2 flex items-center justify-between">
                <p className="text-sm text-muted-foreground">
                  {formatPaise(product.pricePaise)} each
                </p>
                <Quantity
                  label={`${product.name}, ${size}`}
                  value={quantity}
                  max={maxQuantity}
                  onChange={(value) => setQuantity(packId, value)}
                />
              </div>
              {problem && (
                <p className="mt-1 text-sm font-medium text-destructive">
                  {lineProblemLabels[problem]}
                </p>
              )}
            </li>
          );
        })}
      </ul>
      <Totals {...quote.data} />
      <div className="mt-6 space-y-4">
        {subtotalPaise < minOrderPaise && (
          <Notice>
            The smallest order is {formatPaise(minOrderPaise)}. Add{' '}
            {formatPaise(minOrderPaise - subtotalPaise)} more.
          </Notice>
        )}
        {config.data?.ordering === false && <Notice>Ordering is not open yet.</Notice>}
        {canCheckOut ? (
          <Link to="/checkout" className={`${buttonVariants()} w-full`}>
            Choose delivery
          </Link>
        ) : (
          <Button className="w-full" disabled>
            Choose delivery
          </Button>
        )}
      </div>
    </>
  );
}
