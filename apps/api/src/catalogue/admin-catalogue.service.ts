import { randomUUID } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import {
  businessDate,
  formatQuantity,
  type AdminProduct,
  type Category,
  type CategoryInput,
  type CreatePrice,
  type CreateProduct,
  type CreateVariant,
  type ProductInput,
  type ProductStatus,
} from '@freshfactory/contracts';
import { AuditService, type AuditEntry, type Transaction } from '../audit/audit.service.js';
import { changedFields } from '../common/changes.js';
import { Clock } from '../common/clock.js';
import { fromDateColumn, toDateColumn } from '../common/dates.js';
import { orConflict } from '../common/unique.js';
import { PrismaService } from '../database/prisma.service.js';
import { cleanImage } from '../files/clean-image.js';
import { FILE_STORAGE, type FileStorage } from '../files/file-storage.js';
import type { Actor } from '../staff/staff.service.js';
import { toImage } from './to-image.js';

const MAX_IMAGES = 6;

@Injectable()
export class AdminCatalogueService {
  private readonly logger = new Logger(AdminCatalogueService.name);

  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(FILE_STORAGE) private readonly storage: FileStorage,
    @Inject(Clock) private readonly clock: Clock,
  ) {}

  // ---- Categories ----

  async listCategories(): Promise<{ items: Category[]; nextCursor: null }> {
    const items = await this.prisma.category.findMany({
      orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
    });
    return { items, nextCursor: null };
  }

  createCategory(actor: Actor, input: CategoryInput): Promise<Category> {
    const work = this.prisma.$transaction(async (tx) => {
      const category = await tx.category.create({ data: input });
      await this.record(tx, actor, 'category.created', 'category', category.id, input.name, {
        after: input,
      });
      return category;
    });
    return orConflict(work, 'A category with this name already exists.');
  }

  updateCategory(actor: Actor, id: string, input: CategoryInput): Promise<Category> {
    const work = this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM category WHERE id = ${id} FOR UPDATE`;
      const current = await tx.category.findUnique({ where: { id } });
      if (!current) throw new NotFoundException('Category not found.');
      const changes = changedFields(current, input);
      if (!changes) return current;
      await this.record(tx, actor, 'category.updated', 'category', id, current.name, changes);
      return tx.category.update({ where: { id }, data: input });
    });
    return orConflict(work, 'A category with this name already exists.');
  }

  // ---- Products ----

  async listProducts(): Promise<{ items: AdminProduct[]; nextCursor: null }> {
    return { items: await this.load(this.prisma), nextCursor: null };
  }

  async getProduct(id: string, tx: Transaction = this.prisma): Promise<AdminProduct> {
    const [product] = await this.load(tx, id);
    if (!product) throw new NotFoundException('Product not found.');
    return product;
  }

  createProduct(actor: Actor, input: CreateProduct): Promise<AdminProduct> {
    const slug = input.name
      .toLowerCase()
      .normalize('NFKD')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '');
    if (!slug)
      throw new BadRequestException('Use at least one English letter or number in the name.');

    const work = this.prisma.$transaction(async (tx) => {
      await this.checkCategory(tx, input.categoryId);
      const { id } = await tx.product.create({ data: { ...input, slug } });
      await this.record(tx, actor, 'product.created', 'product', id, input.name, { after: input });
      return this.getProduct(id, tx);
    });
    return orConflict(work, 'A product with this name already exists.');
  }

  updateProduct(actor: Actor, id: string, input: ProductInput): Promise<AdminProduct> {
    return this.change(id, async (tx, product) => {
      const changes = changedFields<ProductInput>(product, input);
      if (!changes) return;
      await this.checkCategory(tx, input.categoryId);
      await tx.product.update({ where: { id }, data: input });
      await this.record(tx, actor, 'product.updated', 'product', id, product.name, changes);
    });
  }

  setStatus(actor: Actor, id: string, status: ProductStatus): Promise<AdminProduct> {
    return this.change(id, async (tx, product) => {
      const changes = changedFields(product, { status });
      if (!changes) return;
      const canSell = product.variants.some((v) => v.active && v.currentPricePaise !== null);
      if (status === 'PUBLISHED' && !canSell) {
        throw new ConflictException('Add an active pack size with a current price first.');
      }
      await tx.product.update({ where: { id }, data: { status } });
      await this.record(tx, actor, 'product.status_changed', 'product', id, product.name, changes);
    });
  }

  // ---- Pack sizes and prices ----

  addVariant(actor: Actor, productId: string, input: CreateVariant): Promise<AdminProduct> {
    const work = this.change(productId, async (tx, product) => {
      const variant = await tx.productVariant.create({ data: { ...input, productId } });
      const label = packLabel(product, input.size);
      await this.record(tx, actor, 'pack.created', 'product_variant', variant.id, label, {
        after: { ...input },
      });
    });
    return orConflict(work, 'This pack size or SKU already exists.');
  }

  async setVariantActive(actor: Actor, id: string, active: boolean): Promise<AdminProduct> {
    return this.change(await this.productOfVariant(id), async (tx, product) => {
      const variant = product.variants.find((v) => v.id === id)!;
      const changes = changedFields(variant, { active });
      if (!changes) return;
      await tx.productVariant.update({ where: { id }, data: { active } });
      const label = packLabel(product, variant.size);
      await this.record(tx, actor, 'pack.updated', 'product_variant', id, label, changes);
    });
  }

  async addPrice(actor: Actor, variantId: string, input: CreatePrice): Promise<AdminProduct> {
    const now = this.clock.now();
    const startsAt = input.startsAt ? new Date(input.startsAt) : now;
    if (startsAt < now) throw new BadRequestException('Choose a start time in the future.');

    const work = this.change(await this.productOfVariant(variantId), async (tx, product) => {
      const variant = product.variants.find((v) => v.id === variantId)!;
      const { pricePaise } = input;
      await tx.variantPrice.create({ data: { variantId, pricePaise, startsAt } });
      const label = packLabel(product, variant.size);
      await this.record(tx, actor, 'price.added', 'product_variant', variantId, label, {
        before: { pricePaise: variant.currentPricePaise },
        after: { pricePaise, startsAt: startsAt.toISOString() },
      });
    });
    return orConflict(work, 'A price already starts at that time.');
  }

  async cancelPrice(actor: Actor, id: string): Promise<AdminProduct> {
    const price = await this.prisma.variantPrice.findUnique({
      where: { id },
      include: { variant: true },
    });
    if (!price) throw new NotFoundException('Price not found.');
    return this.change(price.variant.productId, async (tx, product) => {
      // The condition is checked by the database, so a price cannot be removed once it is in force.
      const { count } = await tx.variantPrice.deleteMany({
        where: { id, startsAt: { gt: this.clock.now() } },
      });
      if (count === 0) throw new ConflictException('Only a future price can be cancelled.');
      const label = packLabel(product, price.variant.size);
      await this.record(tx, actor, 'price.cancelled', 'product_variant', price.variantId, label, {
        after: { pricePaise: price.pricePaise, startsAt: price.startsAt.toISOString() },
      });
    });
  }

  // ---- Daily limits ----

  setDailyLimit(actor: Actor, id: string, dailyLimit: number | null): Promise<AdminProduct> {
    return this.change(id, async (tx, product) => {
      const changes = changedFields(product, { dailyLimit });
      if (!changes) return;
      await tx.product.update({ where: { id }, data: { dailyLimit } });
      await this.record(tx, actor, 'product.limit_changed', 'product', id, product.name, changes);
    });
  }

  setMilkFigure(actor: Actor, id: string, milkMlPerMeasure: number | null): Promise<AdminProduct> {
    return this.change(id, async (tx, product) => {
      const changes = changedFields(product, { milkMlPerMeasure });
      if (!changes) return;
      await tx.product.update({ where: { id }, data: { milkMlPerMeasure } });
      await this.record(tx, actor, 'product.milk_changed', 'product', id, product.name, changes);
    });
  }

  /** Null removes the special limit, so the usual one applies again. */
  setDateLimit(
    actor: Actor,
    id: string,
    date: string,
    limit: number | null,
  ): Promise<AdminProduct> {
    if (date < businessDate(this.clock.now())) {
      throw new BadRequestException('Choose today or a later date.');
    }
    return this.change(id, async (tx, product) => {
      const current = product.dateLimits.find((l) => l.date === date)?.limit ?? null;
      const changes = changedFields({ limit: current }, { limit });
      if (!changes) return;
      const key = { productId: id, date: toDateColumn(date) };
      if (limit === null) {
        await tx.productDailyLimit.delete({ where: { productId_date: key } });
      } else {
        await tx.productDailyLimit.upsert({
          where: { productId_date: key },
          create: { ...key, limit },
          update: { limit },
        });
      }
      const label = `${product.name}, ${date}`;
      await this.record(tx, actor, 'product.date_limit_changed', 'product', id, label, changes);
    });
  }

  // ---- Images ----

  async addImage(
    actor: Actor,
    productId: string,
    file: Buffer,
    alt: string,
  ): Promise<AdminProduct> {
    await this.getProduct(productId);
    const { content, width, height } = await cleanImage(file);
    const fileKey = `${randomUUID()}.webp`;
    await this.storage.save(fileKey, content);
    try {
      return await this.change(productId, async (tx, product) => {
        if (product.images.length >= MAX_IMAGES) {
          throw new ConflictException(`A product can have up to ${MAX_IMAGES} photos.`);
        }
        await tx.productImage.create({ data: { productId, fileKey, alt, width, height } });
        await this.record(tx, actor, 'product.image_added', 'product', productId, product.name, {
          after: { alt },
        });
      });
    } catch (error) {
      await this.removeFile(fileKey);
      throw error;
    }
  }

  async removeImage(actor: Actor, id: string): Promise<AdminProduct> {
    const image = await this.prisma.productImage.findUnique({ where: { id } });
    if (!image) throw new NotFoundException('Image not found.');
    const product = await this.change(image.productId, async (tx, current) => {
      const { count } = await tx.productImage.deleteMany({ where: { id } });
      if (count === 0) throw new NotFoundException('Image not found.');
      const { productId, alt } = image;
      await this.record(tx, actor, 'product.image_removed', 'product', productId, current.name, {
        before: { alt },
      });
    });
    await this.removeFile(image.fileKey);
    return product;
  }

  // ---- Shared ----

  /** Locks the product, runs the change, and returns the product as it is afterwards. */
  private change(
    id: string,
    work: (tx: Transaction, product: AdminProduct) => Promise<void>,
  ): Promise<AdminProduct> {
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM product WHERE id = ${id} FOR UPDATE`;
      await work(tx, await this.getProduct(id, tx));
      return this.getProduct(id, tx);
    });
  }

  private async load(tx: Transaction, id?: string): Promise<AdminProduct[]> {
    const now = this.clock.now();
    const rows = await tx.product.findMany({
      where: { id },
      orderBy: [{ category: { sortOrder: 'asc' } }, { sortOrder: 'asc' }, { name: 'asc' }],
      include: {
        images: { orderBy: { createdAt: 'asc' } },
        dateLimits: {
          where: { date: { gte: toDateColumn(businessDate(now)) } },
          orderBy: { date: 'asc' },
        },
        variants: {
          orderBy: { size: 'asc' },
          include: { prices: { orderBy: { startsAt: 'desc' } } },
        },
      },
    });
    return rows.map((row) => ({
      id: row.id,
      slug: row.slug,
      categoryId: row.categoryId,
      name: row.name,
      description: row.description,
      ingredients: row.ingredients,
      storage: row.storage,
      shelfLife: row.shelfLife,
      sortOrder: row.sortOrder,
      unit: row.unit,
      status: row.status,
      dailyLimit: row.dailyLimit,
      milkMlPerMeasure: row.milkMlPerMeasure,
      dateLimits: row.dateLimits.map((l) => ({ date: fromDateColumn(l.date), limit: l.limit })),
      images: row.images.map(toImage),
      variants: row.variants.map(({ id: variantId, size, sku, active, prices }) => ({
        id: variantId,
        size,
        sku,
        active,
        currentPricePaise: prices.find((p) => p.startsAt <= now)?.pricePaise ?? null,
        prices: prices.map((p) => ({
          id: p.id,
          pricePaise: p.pricePaise,
          startsAt: p.startsAt.toISOString(),
        })),
      })),
    }));
  }

  private async productOfVariant(id: string): Promise<string> {
    const variant = await this.prisma.productVariant.findUnique({ where: { id } });
    if (!variant) throw new NotFoundException('Pack size not found.');
    return variant.productId;
  }

  private async checkCategory(tx: Transaction, id: string): Promise<void> {
    if (!(await tx.category.findUnique({ where: { id } }))) {
      throw new BadRequestException('Choose a category that exists.');
    }
  }

  private record(
    tx: Transaction,
    actor: Actor,
    action: string,
    entityType: string,
    entityId: string,
    entityLabel: string,
    changes: Pick<AuditEntry, 'before' | 'after'>,
  ): Promise<void> {
    return this.audit.record(tx, {
      actorId: actor.id,
      requestId: actor.requestId,
      action,
      entityType,
      entityId,
      entityLabel,
      ...changes,
    });
  }

  /** A leftover file is harmless, so failing to remove one must not undo the change. */
  private async removeFile(key: string): Promise<void> {
    await this.storage
      .remove(key)
      .catch(() => this.logger.warn(`Unused image file could not be removed: ${key}`));
  }
}

const packLabel = (product: AdminProduct, size: number) =>
  `${product.name}, ${formatQuantity(size, product.unit)}`;
