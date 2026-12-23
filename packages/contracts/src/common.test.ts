import { describe, expect, it } from 'vitest';
import { phoneSchema } from './common.js';
import { addressInputSchema } from './customer.js';
import { hasPermission, staffRoles } from './staff.js';

describe('phoneSchema', () => {
  it.each(['9876543210', '+91 98765 43210', '919876543210', '098765-43210'])('accepts %s', (v) => {
    expect(phoneSchema.parse(v)).toBe('+919876543210');
  });
  it('keeps a number that starts with 91', () => {
    expect(phoneSchema.parse('9198765432')).toBe('+919198765432');
  });
  it.each(['12345', '5876543210', '98765432101', '+1 9876543210', ''])('rejects %s', (v) => {
    expect(phoneSchema.safeParse(v).success).toBe(false);
  });
});

it.each(['012345', '56010', '5601000', 'abcdef'])('rejects pincode %s', (pincode) => {
  const { error } = addressInputSchema.safeParse({ pincode });
  expect(error?.issues.some((i) => i.path[0] === 'pincode')).toBe(true);
});

it('gives each permission only to the agreed roles', () => {
  const rolesWith = (p: Parameters<typeof hasPermission>[1]) =>
    staffRoles.filter((role) => hasPermission(role, p));
  expect(rolesWith('staff.manage')).toEqual(['OWNER_ADMIN']);
  expect(rolesWith('audit.view')).toEqual(['OWNER_ADMIN']);
  expect(rolesWith('catalogue.manage')).toEqual(['OWNER_ADMIN']);
  expect(rolesWith('delivery.manage')).toEqual(['OWNER_ADMIN']);
  expect(rolesWith('catalogue.limits')).toEqual(['OWNER_ADMIN', 'OPERATIONS_MANAGER']);
  expect(rolesWith('delivery.exceptions')).toEqual(['OWNER_ADMIN', 'OPERATIONS_MANAGER']);
  expect(rolesWith('catalogue.view')).toEqual(['OWNER_ADMIN', 'OPERATIONS_MANAGER', 'SUPPORT']);
  expect(rolesWith('customer.view')).toEqual(['OWNER_ADMIN', 'OPERATIONS_MANAGER', 'SUPPORT']);
});
