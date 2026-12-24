import sharp from 'sharp';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { startTestApp, uniqueEmail, type Browser, type TestApp } from './support.js';

let t: TestApp;
let owner: Browser;
let manager: Browser;
let categoryId: string;
beforeAll(async () => {
  t = await startTestApp();
  owner = (await t.signInStaff('OWNER_ADMIN')).browser;
  manager = (await t.signInStaff('OPERATIONS_MANAGER')).browser;
  categoryId = (await owner.post('/admin/categories', { name: 'Milk' })).body.id;
});
afterEach(() => t.setTime(null));
afterAll(() => t.app.close());

let counter = 0;
async function createProduct() {
  const name = `Milk ${++counter}`;
  const { body } = await owner.post('/admin/products', { categoryId, name, unit: 'ML' });
  return body as { id: string; slug: string; name: string };
}
async function addPack(productId: string, size = 500) {
  const response = await owner.post(`/admin/products/${productId}/variants`, {
    size,
    sku: `milk-${productId.slice(0, 8)}-${size}`,
  });
  return response.body.variants.find((v: { size: number }) => v.size === size).id as string;
}
async function publishedProduct() {
  const product = await createProduct();
  const packId = await addPack(product.id);
  await owner.post(`/admin/variants/${packId}/prices`, { pricePaise: 3500 });
  await owner.put(`/admin/products/${product.id}/status`, { status: 'PUBLISHED' });
  return { ...product, packId };
}
const publicGet = (slug: string) => t.customerBrowser().get(`/catalogue/products/${slug}`);

describe('publishing', () => {
  it('needs a pack with a current price, then shows customers only public fields', async () => {
    const product = await createProduct();
    const status = (value: string) =>
      owner.put(`/admin/products/${product.id}/status`, { status: value });
    expect((await status('PUBLISHED')).status).toBe(409);
    const packId = await addPack(product.id);
    await owner.post(`/admin/variants/${packId}/prices`, {
      pricePaise: 3500,
      startsAt: new Date(Date.now() + 86_400_000).toISOString(),
    });
    expect((await status('PUBLISHED')).status).toBe(409);
    await owner.post(`/admin/variants/${packId}/prices`, { pricePaise: 3000 });
    expect((await publicGet(product.slug)).status).toBe(404);
    expect((await status('PUBLISHED')).status).toBe(200);

    await owner.put(`/admin/products/${product.id}/daily-limit`, { limit: 77_777 });
    const response = await publicGet(product.slug);
    expect(response.body.packs).toEqual([{ id: packId, size: 500, pricePaise: 3000 }]);
    for (const secret of ['3500', '77777', 'sku', 'MILK-', 'dailyLimit']) {
      expect(response.text).not.toContain(secret);
    }

    await status('HIDDEN');
    expect((await publicGet(product.slug)).status).toBe(404);
  });

  it('hides a product when its last pack or category is switched off', async () => {
    const product = await publishedProduct();
    await owner.patch(`/admin/variants/${product.packId}`, { active: false });
    expect((await publicGet(product.slug)).status).toBe(404);
    await owner.patch(`/admin/variants/${product.packId}`, { active: true });
    await owner.patch(`/admin/categories/${categoryId}`, { name: 'Milk', active: false });
    expect((await publicGet(product.slug)).status).toBe(404);
    await owner.patch(`/admin/categories/${categoryId}`, { name: 'Milk', active: true });
    expect((await publicGet(product.slug)).status).toBe(200);
  });

  it('refuses a second product, pack or SKU with the same name', async () => {
    const product = await createProduct();
    await addPack(product.id);
    const again = await owner.post('/admin/products', {
      categoryId,
      name: product.name,
      unit: 'G',
    });
    expect(again.status).toBe(409);
    const pack = await owner.post(`/admin/products/${product.id}/variants`, {
      size: 500,
      sku: 'OTHER-1',
    });
    expect(pack.status).toBe(409);
  });
});

describe('prices', () => {
  it('change at the exact start time and keep their history', async () => {
    const product = await publishedProduct();
    const startsAt = '2030-01-01T00:00:00.000Z';
    await owner.post(`/admin/variants/${product.packId}/prices`, { pricePaise: 4000, startsAt });
    const price = async () => (await publicGet(product.slug)).body.packs[0].pricePaise;
    t.setTime('2029-12-31T23:59:59.999Z');
    expect(await price()).toBe(3500);
    t.setTime(startsAt);
    expect(await price()).toBe(4000);
    const { variants } = (await owner.get(`/admin/products/${product.id}`)).body;
    expect(variants[0].prices.map((p: { pricePaise: number }) => p.pricePaise)).toEqual([
      4000, 3500,
    ]);
  });

  it('can be cancelled only before they start', async () => {
    const { packId } = await publishedProduct();
    const startsAt = new Date(Date.now() + 86_400_000).toISOString();
    const { body } = await owner.post(`/admin/variants/${packId}/prices`, {
      pricePaise: 4000,
      startsAt,
    });
    const [future, current] = body.variants[0].prices;
    expect((await owner.delete(`/admin/prices/${current.id}`)).status).toBe(409);
    expect((await owner.delete(`/admin/prices/${future.id}`)).status).toBe(200);
  });

  it.each([{ pricePaise: 0 }, { pricePaise: 35.5 }, { pricePaise: -1 }, { pricePaise: null }])(
    'refuse %o',
    async (body) => {
      const { packId } = await publishedProduct();
      expect((await owner.post(`/admin/variants/${packId}/prices`, body)).status).toBe(422);
    },
  );

  it('cannot start in the past', async () => {
    const { packId } = await publishedProduct();
    const body = { pricePaise: 1, startsAt: '2020-01-01T00:00:00Z' };
    expect((await owner.post(`/admin/variants/${packId}/prices`, body)).status).toBe(400);
  });
});

describe('daily limits', () => {
  it('let the manager stop one date, shown to customers without the number', async () => {
    t.setTime('2030-01-01T06:00:00Z');
    const product = await publishedProduct();
    const path = `/admin/products/${product.id}`;
    expect((await manager.put(`${path}/daily-limit`, { limit: 100_000 })).status).toBe(200);
    await manager.put(`${path}/daily-limits/2030-01-03`, { limit: 0 });
    expect((await publicGet(product.slug)).body.unavailableDates).toEqual(['2030-01-03']);
    await manager.put(`${path}/daily-limits/2030-01-03`, { limit: null });
    expect((await publicGet(product.slug)).body.unavailableDates).toEqual([]);
    expect((await manager.put(`${path}/daily-limits/2029-12-31`, { limit: 0 })).status).toBe(400);
    expect((await manager.put(`${path}/daily-limits/2030-02-30`, { limit: 0 })).status).toBe(422);
  });

  it('are recorded with who changed them', async () => {
    const product = await createProduct();
    await manager.put(`/admin/products/${product.id}/daily-limit`, { limit: 5000 });
    await manager.put(`/admin/products/${product.id}/daily-limit`, { limit: 5000 });
    const { items } = (await owner.get('/audit-events')).body;
    expect(items[0]).toMatchObject({
      actorName: 'OPERATIONS_MANAGER',
      action: 'product.limit_changed',
      before: { dailyLimit: null },
      after: { dailyLimit: 5000 },
    });
    expect(items[1].entityId).toBe(product.id);
    expect(items[1].action).toBe('product.created');
  });
});

describe('photos', () => {
  const photo = () =>
    sharp({ create: { width: 2000, height: 1000, channels: 3, background: '#fff' } })
      .withExif({ IFD0: { Copyright: 'hidden-owner-details' } })
      .jpeg()
      .toBuffer();

  it('are resized, stripped of hidden data and served safely', async () => {
    const product = await publishedProduct();
    const input = await photo();
    expect(input.includes('hidden-owner-details')).toBe(true);
    const upload = await owner.upload(`/admin/products/${product.id}/images`, input, {
      alt: 'Milk bottle',
    });
    expect(upload.status).toBe(201);
    const [image] = (await publicGet(product.slug)).body.images;
    expect(image).toMatchObject({ alt: 'Milk bottle', width: 1200, height: 600 });
    expect(image.url).toMatch(/^\/api\/v1\/media\/[0-9a-f-]{36}\.webp$/);

    const file = await t.customerBrowser().get(image.url.replace('/api/v1', ''));
    expect(file.headers).toMatchObject({
      'content-type': 'image/webp',
      'x-content-type-options': 'nosniff',
    });
    expect((await sharp(file.body).metadata()).exif).toBeUndefined();

    expect((await owner.delete(`/admin/images/${image.id}`)).status).toBe(200);
    expect((await t.customerBrowser().get(image.url.replace('/api/v1', ''))).status).toBe(404);
  });

  it('refuse other files, damaged photos and very large files', async () => {
    const { id } = await createProduct();
    const send = (file: Buffer) => owner.upload(`/admin/products/${id}/images`, file, { alt: 'x' });
    expect((await send(Buffer.from('<script>alert(1)</script>'))).status).toBe(400);
    expect(
      (await send(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="5" height="5"/>')))
        .status,
    ).toBe(400);
    expect((await send((await photo()).subarray(0, 3000))).status).toBe(400);
    expect((await send(Buffer.alloc(9 * 1024 * 1024))).status).toBe(413);
    expect(
      (await manager.upload(`/admin/products/${id}/images`, await photo(), { alt: 'x' })).status,
    ).toBe(403);
  });

  it('cannot be used to read other files', async () => {
    const browser = t.customerBrowser();
    expect((await browser.get('/media/..%2F..%2Fpackage.json')).status).toBe(404);
    expect((await browser.get('/media/.env')).status).toBe(404);
  });
});

it('says clearly when something does not exist', async () => {
  expect((await owner.get('/admin/products/nope')).status).toBe(404);
  expect((await owner.patch('/admin/variants/nope', { active: true })).status).toBe(404);
  const body = { categoryId: 'nope', name: uniqueEmail(), unit: 'ML' };
  expect((await owner.post('/admin/products', body)).status).toBe(400);
});
