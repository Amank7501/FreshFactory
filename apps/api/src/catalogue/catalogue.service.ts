import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import { addDays, businessDate, type PublicProduct } from '@freshfactory/contracts';
import { Clock } from '../common/clock.js';
import { fromDateColumn, toDateColumn } from '../common/dates.js';
import { PrismaService } from '../database/prisma.service.js';
import { dayKey, orderedAmounts } from '../orders/capacity.js';
import { SettingsService } from '../settings/settings.service.js';
import { toImage } from './to-image.js';

/** The published catalogue. Drafts, hidden packs and future prices never leave this service. */
@Injectable()
export class CatalogueService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(SettingsService) private readonly settings: SettingsService,
    @Inject(Clock) private readonly clock: Clock,
  ) {}

  async list(): Promise<{ items: PublicProduct[]; nextCursor: null }> {
    return { items: await this.find(), nextCursor: null };
  }

  async get(slug: string): Promise<PublicProduct> {
    const [product] = await this.find(slug);
    if (!product) throw new NotFoundException('Product not found.');
    return product;
  }

  private async find(slug?: string): Promise<PublicProduct[]> {
    const now = this.clock.now();
    const { bookingWindowDays } = await this.settings.getDelivery();
    const firstDate = addDays(businessDate(now), 1);
    const dates = Array.from({ length: bookingWindowDays }, (_, i) => addDays(firstDate, i));

    const products = await this.prisma.product.findMany({
      where: { slug, status: 'PUBLISHED', category: { active: true } },
      orderBy: [{ category: { sortOrder: 'asc' } }, { sortOrder: 'asc' }, { name: 'asc' }],
      include: {
        category: true,
        images: { orderBy: { createdAt: 'asc' } },
        dateLimits: { where: { date: { in: dates.map(toDateColumn) } } },
        variants: {
          where: { active: true },
          orderBy: { size: 'asc' },
          include: {
            prices: { where: { startsAt: { lte: now } }, orderBy: { startsAt: 'desc' }, take: 1 },
          },
        },
      },
    });

    const ordered = await orderedAmounts(
      this.prisma,
      products.map((p) => p.id),
      dates,
      now,
    );

    return products
      .map((product) => {
        const limits = new Map(product.dateLimits.map((l) => [fromDateColumn(l.date), l.limit]));
        return {
          slug: product.slug,
          name: product.name,
          category: product.category.name,
          description: product.description,
          ingredients: product.ingredients,
          storage: product.storage,
          shelfLife: product.shelfLife,
          unit: product.unit,
          images: product.images.map(toImage),
          packs: product.variants.flatMap(({ id, size, prices: [price] }) =>
            price ? [{ id, size, pricePaise: price.pricePaise }] : [],
          ),
          unavailableDates: dates.filter((date) => {
            const limit = limits.get(date) ?? product.dailyLimit;
            if (limit === null) return false;
            // Packs are sorted by size, so the first one is the smallest that could still fit.
            const smallest = product.variants[0]?.size ?? 1;
            return limit - (ordered.get(dayKey(product.id, date)) ?? 0) < smallest;
          }),
        };
      })
      .filter((product) => product.packs.length > 0);
  }
}
