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
  const runJobs = () => t.app.get(MaintenanceService).run();
  const minutesLater = (minutes: number) =>
    t.setTime(new Date(Date.now() + minutes * 60_000).toISOString());
  const ledger = async (orderId: string) =>
    (await t.prisma.ledgerEntry.findMany({ where: { orderId }, orderBy: { id: 'asc' } })).map(
      (e) => [e.type, e.amountPaise],
    );

  return { owner, date, createStock, orderBody, placeOrder, pay, runJobs, minutesLater, ledger };
}
export type Shop = Awaited<ReturnType<typeof openShop>>;
