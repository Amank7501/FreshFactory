import type { CartItem, LineProblem, OrderSettings, Quote } from '@freshfactory/contracts';
import type { Transaction } from '../audit/audit.service.js';
import { toImage } from '../catalogue/to-image.js';
import { toDateColumn } from '../common/dates.js';
import { dayKey, orderedAmounts } from './capacity.js';

/** Payment providers refuse amounts below one rupee. */
const SMALLEST_PAYMENT_PAISE = 100;

export interface PricedItem {
  productId: string;
  variantId: string;
  productName: string;
  sku: string;
  size: number;
  unit: 'ML' | 'G' | 'PIECE';
  quantity: number;
  pricePaise: number;
}

/** The one place where a cart is checked and priced, for both the cart page and the order itself. */
export async function priceCart(
  tx: Transaction,
  items: CartItem[],
  date: string | undefined,
  now: Date,
  settings: OrderSettings,
): Promise<{ quote: Quote; items: PricedItem[] }> {
  const variants = await tx.productVariant.findMany({
    where: {
      id: { in: items.map((i) => i.packId) },
      active: true,
      product: { status: 'PUBLISHED', category: { active: true } },
    },
    include: {
      prices: { where: { startsAt: { lte: now } }, orderBy: { startsAt: 'desc' }, take: 1 },
      product: {
        include: {
          images: { orderBy: { createdAt: 'asc' }, take: 1 },
          dateLimits: { where: { date: { in: date ? [toDateColumn(date)] : [] } } },
        },
      },
    },
  });
  const byId = new Map(variants.map((v) => [v.id, v]));

  const wanted = new Map<string, number>();
  for (const { packId, quantity } of items) {
    const variant = byId.get(packId);
    if (!variant) continue;
    const { productId, size } = variant;
    wanted.set(productId, (wanted.get(productId) ?? 0) + size * quantity);
  }
  const ordered = date ? await orderedAmounts(tx, [...wanted.keys()], [date], now) : new Map();

  const priced: PricedItem[] = [];
  const lines = items.map(({ packId, quantity }): Quote['lines'][number] => {
    const variant = byId.get(packId);
    const price = variant?.prices[0];
    if (!variant || !price) {
      return { packId, quantity, product: null, totalPaise: 0, problem: 'UNAVAILABLE' };
    }
    const { product, productId, size, sku } = variant;
    const { pricePaise } = price;

    let problem: LineProblem | null = null;
    const limit = date ? (product.dateLimits[0]?.limit ?? product.dailyLimit) : null;
    if (quantity > settings.maxQuantity) problem = 'TOO_MANY';
    else if (limit === 0) problem = 'NOT_ON_DATE';
    else if (date && limit !== null) {
      const left = limit - (ordered.get(dayKey(productId, date)) ?? 0);
      if ((wanted.get(productId) ?? 0) > left) problem = 'NOT_ENOUGH';
    }

    const { name, slug, unit } = product;
    priced.push({
      productId,
      variantId: packId,
      productName: name,
      sku,
      size,
      unit,
      quantity,
      pricePaise,
    });
    const [image] = product.images;
    return {
      packId,
      quantity,
      product: { name, slug, size, unit, image: image ? toImage(image) : null, pricePaise },
      totalPaise: pricePaise * quantity,
      problem,
    };
  });

  const subtotalPaise = lines.reduce((sum, line) => sum + line.totalPaise, 0);
  const { deliveryFeePaise, minOrderPaise, maxQuantity } = settings;
  const totalPaise = subtotalPaise + deliveryFeePaise;
  return {
    items: priced,
    quote: {
      lines,
      subtotalPaise,
      deliveryFeePaise,
      totalPaise,
      minOrderPaise,
      maxQuantity,
      canOrder:
        lines.every((line) => !line.problem) &&
        subtotalPaise >= minOrderPaise &&
        totalPaise >= SMALLEST_PAYMENT_PAISE,
    },
  };
}
