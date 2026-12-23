import { randomInt, randomUUID } from 'node:crypto';
import { test as base, expect } from '@playwright/test';

export { expect };

export const test = base.extend({
  // Playwright requires this first argument to be written as an empty pattern.
  // eslint-disable-next-line no-empty-pattern
  extraHTTPHeaders: async ({}, use) => {
    await use({ 'x-forwarded-for': `10.${randomInt(256)}.${randomInt(256)}.${randomInt(1, 255)}` });
  },
});

export const uniqueEmail = (name: string) => `${name}-${randomUUID()}@example.com`;

/** Waits until the newest email to someone contains a text, and returns the email's text. */
export async function readEmail(to: string, containing = ''): Promise<string> {
  let text = '';
  await expect(async () => {
    const query = encodeURIComponent(`to:"${to}"`);
    const search = await fetch(`http://localhost:8025/api/v1/search?query=${query}`);
    const { messages } = (await search.json()) as { messages: { ID: string }[] };
    expect(messages.length).toBeGreaterThan(0);
    const message = await fetch(`http://localhost:8025/api/v1/message/${messages[0]!.ID}`);
    text = ((await message.json()) as { Text: string }).Text;
    expect(text).toContain(containing);
  }).toPass({ timeout: 20_000 });
  return text;
}
