import { expect, it } from 'vitest';
import { decrypt, encrypt } from './encryption.js';

const secret = 'a-secret-that-is-long-enough-for-this';

it('reads back only with the same secret, owner and content', () => {
  const sealed = encrypt(secret, 'farmer-1', 'account 123456789');
  expect(sealed).not.toContain('123456789');
  expect(decrypt(secret, 'farmer-1', sealed)).toBe('account 123456789');
  expect(decrypt(`${secret}!`, 'farmer-1', sealed)).toBeNull();
  expect(decrypt(secret, 'farmer-2', sealed)).toBeNull();
  const last = sealed.at(-5) === 'A' ? 'B' : 'A';
  expect(decrypt(secret, 'farmer-1', sealed.slice(0, -5) + last + sealed.slice(-4))).toBeNull();
  expect(decrypt(secret, 'farmer-1', 'v1.')).toBeNull();
});

it('never gives the same result twice', () => {
  expect(encrypt(secret, 'farmer-1', 'x')).not.toBe(encrypt(secret, 'farmer-1', 'x'));
});
