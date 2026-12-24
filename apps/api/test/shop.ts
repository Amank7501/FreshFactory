import { randomInt, randomUUID } from 'node:crypto';
import { addDays, businessDate, type Order } from '@freshfactory/contracts';
import { MaintenanceService } from '../src/jobs/maintenance.service.js';
import type { Browser, TestApp } from './support.js';

// Test files can share a database, so each starts at a different place.
let next = randomInt(100_000, 899_000);

/** Sets up a published product and a delivery area, and offers short helpers for ordering. */
export async function openShop(t: TestApp) {
  const owner = (await t.signInStaff('OWNER_ADMIN')).browser;
  const { body: category } = await owner.post('/admin/categories', {
    name: `Milk ${randomUUID()}`,
  });

  const createStock = async (options: { capacity?: number; dailyLimit?: number } = {}) => {
    const pincode = String(++next);
    const zone = (
      await owner.post('/admin/zones', {
        name: `Area ${pincode}`,
        active: true,
        pincodes: [pincode],
      })
    ).body;
    const slot = {
      name: 'Morning',
      startMinute: 360,
      endMinute: 480,
      weekdays: [0, 1, 2, 3, 4, 5, 6],
      capacity: options.capacity ?? 50,
      cutoffDaysBefore: 1,
      cutoffMinute: 1260,
      active: true,
    };
    const withSlot = (await owner.post(`/admin/zones/${zone.id}/slots`, slot)).body;
    const product = (
      await owner.post('/admin/products', {
        categoryId: category.id,
        name: `Milk ${pincode}`,
        unit: 'ML',
      })
    ).body;
    const packs: string[] = [];
    for (const [size, pricePaise] of [
      [500, 3500],
      [1000, 6800],
    ] as const) {
      const { body } = await owner.post(`/admin/products/${product.id}/variants`, {
        size,
        sku: `S-${pincode}-${size}`,
      });
      const pack = body.variants.find((v: { size: number }) => v.size === size).id as string;
      await owner.post(`/admin/variants/${pack}/prices`, { pricePaise });
      packs.push(pack);
    }
    await owner.put(`/admin/products/${product.id}/status`, { status: 'PUBLISHED' });
    if (options.dailyLimit !== undefined) {
      await owner.put(`/admin/products/${product.id}/daily-limit`, { limit: options.dailyLimit });
    }
    return {
      pincode,
      zone: { id: zone.id as string, name: zone.name as string },
      slot,
      slotId: withSlot.slots[0].id as string,
      productId: product.id as string,
      slug: product.slug as string,
      half: packs[0]!,
      litre: packs[1]!,
    };
  };
  type Stock = Awaited<ReturnType<typeof createStock>>;

  /** Three days ahead, so the cutoff is never close to the real time. */
  const date = addDays(businessDate(new Date()), 3);
  const orderBody = (stock: Stock, addressId: string, change: object = {}) => ({
    checkoutKey: randomUUID(),
    items: [{ packId: stock.half, quantity: 2 }],
    addressId,
    date,
    slotId: stock.slotId,
    expectedTotalPaise: 7000,
    ...change,
  });
  const placeOrder = async (stock: Stock) => {
    const customer = await t.readyCustomer(stock.pincode);
    const { body, status } = await customer.browser.post(
      '/orders',
      orderBody(stock, customer.addressId),
    );
    if (status !== 201) throw new Error(`Order failed: ${JSON.stringify(body)}`);
    return { ...customer, order: body as Order };
  };
  const pay = async (browser: Browser, id: string, outcome = 'success') => {
    await browser.post(`/orders/${id}/payment`);
    return (await browser.post(`/orders/${id}/payment/test`, { outcome })).body as Order;
  };
  /** Makes a batch with packs directly in the database, for tests about something else. */
  const makePacks = async (
    { productId, variantId, size }: { productId: string; variantId: string; size: number },
    packs: number,
    options: { useBy?: string; released?: boolean; packedOn?: string; output?: number } = {},
  ) => {
    const { prisma } = t;
    const day = new Date(options.packedOn ?? businessDate(new Date()));
    const output = options.output ?? size * packs;
    const key = () => randomUUID();
    const farmer = await prisma.farmer.create({
      data: { name: 'Ravi', phone: '+919876501234', location: 'Village', createdAt: new Date() },
    });
    const milk = await prisma.milkCollection.create({
      data: {
        number: `M-${key()}`,
        requestKey: key(),
        farmerId: farmer.id,
        status: 'ACCEPTED',
        session: 'MORNING',
        date: day,
        minute: 0,
        quantityMl: output,
        temperature: 60,
        fat: 420,
        snf: 840,
        place: 'Village',
        forDate: day,
      },
    });
    const processor = await prisma.processor.create({
      data: {
        name: 'Dairy',
        address: 'Plot 1',
        licenceNumber: 'L-1',
        licenceExpiresOn: new Date('2099-01-01'),
        contactName: 'Kiran',
        phone: '+919876501234',
        active: false,
      },
    });
    const batch = await prisma.processingBatch.create({
      data: {
        number: `BT-${key()}`,
        requestKey: key(),
        productId,
        processorId: processor.id,
        reference: '',
        operator: 'Kiran',
        date: day,
        minute: 0,
        output,
        notes: '',
        milk: { create: { collectionId: milk.id, quantityMl: output } },
      },
    });
    const number = `PK-${key()}`;
    const pack = await prisma.packBatch.create({
      data: {
        number,
        requestKey: key(),
        batchId: batch.id,
        variantId,
        packs,
        packedOn: day,
        useBy: new Date(options.useBy ?? addDays(date, 30)),
        code: number,
        packagingLot: '',
      },
    });
    if (options.released !== false) {
      await prisma.packBatch.update({ where: { id: pack.id }, data: { status: 'RELEASED' } });
    }
    return { id: pack.id, number, batchId: batch.id, milkId: milk.id };
  };
  /** Puts released packs into an order. */
  const fillOrder = async (orderId: string) => {
    const items = await t.prisma.orderItem.findMany({ where: { orderId } });
    for (const item of items) {
      const { id: packBatchId } = await makePacks(item, item.quantity);
      const { id: orderItemId, quantity } = item;
      await t.prisma.orderItemPack.create({ data: { orderItemId, packBatchId, quantity } });
    }
  };
  const runJobs = () => t.app.get(MaintenanceService).run();
  const minutesLater = (minutes: number) =>
    t.setTime(new Date(Date.now() + minutes * 60_000).toISOString());
  const ledger = async (orderId: string) =>
    (await t.prisma.ledgerEntry.findMany({ where: { orderId }, orderBy: { id: 'asc' } })).map(
      (e) => [e.type, e.amountPaise],
    );

  return {
    owner,
    date,
    createStock,
    orderBody,
    placeOrder,
    pay,
    makePacks,
    fillOrder,
    runJobs,
    minutesLater,
    ledger,
  };
}
export type Shop = Awaited<ReturnType<typeof openShop>>;
