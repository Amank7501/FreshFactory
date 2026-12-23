import {
  formatDate,
  formatPaise,
  formatQuantity,
  publicProductSchema,
} from '@freshfactory/contracts';
import { ApiError, apiGet, LoadError, Loading, Notice } from '@freshfactory/ui';
import { useQuery } from '@tanstack/react-query';
import { useParams } from 'react-router';
import { PincodeCheck } from '../pincode-check.js';
import { ProductPhoto } from '../product-photo.js';
import { NotFoundPage } from './not-found.js';

export function ProductPage() {
  const { slug = '' } = useParams();
  const query = useQuery({
    queryKey: ['products', slug],
    queryFn: ({ signal }) =>
      apiGet(`/catalogue/products/${encodeURIComponent(slug)}`, publicProductSchema, signal),
  });
  if (query.isPending) return <Loading />;
  if (query.isError) {
    if (query.error instanceof ApiError && query.error.status === 404) return <NotFoundPage />;
    return <LoadError error={query.error} onRetry={() => void query.refetch()} />;
  }

  const product = query.data;
  const facts = [
    ['Ingredients', product.ingredients],
    ['Storage', product.storage],
    ['Shelf life', product.shelfLife],
  ].filter(([, value]) => value);
  return (
    <article>
      <ProductPhoto image={product.images[0]} className="aspect-[4/3] w-full" />
      {product.images.length > 1 && (
        <ul className="mt-3 grid grid-cols-4 gap-3">
          {product.images.slice(1).map((image) => (
            <li key={image.id}>
              <ProductPhoto image={image} className="aspect-square w-full" />
            </li>
          ))}
        </ul>
      )}
      <h1 className="mt-6 text-3xl font-bold tracking-tight">{product.name}</h1>
      {product.description && (
        <p className="mt-3 whitespace-pre-line text-muted-foreground">{product.description}</p>
      )}
      <h2 className="mt-8 font-semibold">Pack sizes</h2>
      <ul className="mt-2 divide-y divide-border border-y border-border">
        {product.packs.map((pack) => (
          <li key={pack.id} className="flex justify-between py-3">
            <span>{formatQuantity(pack.size, product.unit)}</span>
            <span className="font-semibold">{formatPaise(pack.pricePaise)}</span>
          </li>
        ))}
      </ul>
      <p className="mt-2 text-sm text-muted-foreground">Prices include any tax.</p>
      {product.unavailableDates.length > 0 && (
        <div className="mt-5">
          <Notice>Not available on {product.unavailableDates.map(formatDate).join('; ')}.</Notice>
        </div>
      )}
      {facts.length > 0 && (
        <dl className="mt-8 space-y-4">
          {facts.map(([label, value]) => (
            <div key={label}>
              <dt className="font-semibold">{label}</dt>
              <dd className="whitespace-pre-line text-muted-foreground">{value}</dd>
            </div>
          ))}
        </dl>
      )}
      <div className="mt-8 border-t border-border pt-5">
        <PincodeCheck />
      </div>
    </article>
  );
}
