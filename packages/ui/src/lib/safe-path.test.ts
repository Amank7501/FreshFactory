import { expect, it } from 'vitest';
import { safePath } from './safe-path.js';

it('keeps paths inside the app', () => {
  expect(safePath('/addresses?new=1')).toBe('/addresses?new=1');
});

it.each([
  null,
  '',
  'https://evil.example',
  '//evil.example',
  '/\\evil.example',
  'javascript:alert(1)',
])('replaces %s with the home page', (value) => {
  expect(safePath(value)).toBe('/');
});
