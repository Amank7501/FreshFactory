import { formatPaise, formatQuantity, listOf, publicProductSchema } from '@freshfactory/contracts';
import { apiGet, LoadError, Loading } from '@freshfactory/ui';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import { PincodeCheck } from '../pincode-check.js';
import { ProductPhoto } from '../product-photo.js';
import { useMe, usePublicConfig } from '../session.js';

export function HomePage() {
  const { data: customer } = useMe();
  return (
    <>
      <h1 className="text-3xl font-bold tracking-tight">
        {customer?.name ? `Hello, ${customer.name}` : 'Farm-sourced dairy, delivered to your home'}
      </h1>
      <div className="my-6 border-y border-border py-5">
        <PincodeCheck />
      </div>
      <Products />
    </>
  );
}

function Products() {
  const config = usePublicConfig();
  const products = useQuery({
    queryKey: ['products'],
    queryFn: ({ signal }) => apiGet('/catalogue/products', listOf(publicProductSchema), signal),
  });
  if (products.isPending) return <Loading />;
  if (products.isError) {
    return <LoadError error={products.error} onRetry={() => void products.refetch()} />;
  }
  const { items } = products.data;
  return (
    <section aria-labelledby="products-heading">
      <h2 id="products-heading" className="text-xl font-semibold">
        Products
      </h2>
      {items.length === 0 && (
        <p className="mt-3 text-muted-foreground">Our products will appear here soon.</p>
      )}
      <ul className="mt-2 divide-y divide-border">
        {items.map((product) => (
          <li key={product.slug}>
            <Link to={`/products/${product.slug}`} className="group flex items-center gap-4 py-4">
              <ProductPhoto image={product.images[0]} className="size-24 shrink-0" />
              <span>
                <span className="block text-lg font-semibold group-hover:underline">
                  {product.name}
                </span>
                {product.packs.map((pack) => (
                  <span key={pack.id} className="block text-muted-foreground">
                    {formatQuantity(pack.size, product.unit)}, {formatPaise(pack.pricePaise)}
                  </span>
                ))}
              </span>
            </Link>
          </li>
        ))}
      </ul>
      {items.length > 0 && config.data?.ordering === false && (
        <p className="text-sm text-muted-foreground">Ordering is not open yet.</p>
      )}
    </section>
  );
}
