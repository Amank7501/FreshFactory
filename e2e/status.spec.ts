import { expect, test } from '@playwright/test';

test('shows a working API and database', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toContainText('FreshFactory');
  await expect(page.getByText('Working', { exact: true })).toHaveCount(2);
});

test('shows a problem and recovers after checking again', async ({ page }) => {
  await page.route('**/api/v1/**', (route) => route.fulfill({ status: 502, body: 'Bad gateway' }));
  await page.goto('/');
  await expect(page.getByText('Not reachable')).toHaveCount(2);

  await page.unroute('**/api/v1/**');
  await page.getByRole('button', { name: 'Check again' }).click();
  await expect(page.getByText('Working', { exact: true })).toHaveCount(2);
});

test('shows a helpful page for an unknown address', async ({ page }) => {
  await page.goto('/nothing-here');
  await page.getByRole('link', { name: 'Go to home' }).click();
  await expect(page.getByRole('heading', { name: 'System status' })).toBeVisible();
});

test('customer app is installable and never caches the API', async ({ page, request }) => {
  test.skip(test.info().project.name !== 'customer', 'Only the customer app is a PWA');
  const manifest = await (await request.get('/manifest.webmanifest')).json();
  expect(manifest).toMatchObject({ name: 'FreshFactory', display: 'standalone' });
  for (const icon of manifest.icons) {
    expect((await request.get(icon.src)).headers()['content-type']).toBe('image/png');
  }

  await page.goto('/');
  await page.evaluate(() => navigator.serviceWorker.ready);
  const cached = await page.evaluate(async () => {
    const names = await caches.keys();
    const requests = await Promise.all(names.map(async (n) => (await caches.open(n)).keys()));
    return requests.flat().map((r) => r.url);
  });
  expect(cached.length).toBeGreaterThan(0);
  expect(cached.filter((url) => url.includes('/api/'))).toEqual([]);
});
