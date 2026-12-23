import { createParamDecorator, SetMetadata, type ExecutionContext } from '@nestjs/common';
import type { Permission, StaffRole } from '@freshfactory/contracts';
import type { Request } from 'express';

export interface CurrentCustomer {
  id: string;
}

export interface CurrentStaff {
  id: string;
  name: string;
  email: string;
  role: StaffRole;
  active: boolean;
  twoFactorEnabled: boolean;
}

declare global {
  // Express offers only this namespace for adding request fields.
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      customer?: CurrentCustomer;
      staff?: CurrentStaff;
    }
  }
}

export type Access =
  | { kind: 'public' }
  | { kind: 'customer' }
  | { kind: 'staff'; permission?: Permission; allowWithoutTwoFactor?: boolean };

export const ACCESS_KEY = 'access';

/** Every route must state who may call it. Routes without one of these are refused. */
export const Public = () => SetMetadata(ACCESS_KEY, { kind: 'public' } satisfies Access);
export const CustomerOnly = () => SetMetadata(ACCESS_KEY, { kind: 'customer' } satisfies Access);
export const StaffOnly = (options: Omit<Extract<Access, { kind: 'staff' }>, 'kind'> = {}) =>
  SetMetadata(ACCESS_KEY, { kind: 'staff', ...options } satisfies Access);

const fromRequest = <K extends 'customer' | 'staff'>(key: K) =>
  createParamDecorator((_data: unknown, context: ExecutionContext) => {
    const value = context.switchToHttp().getRequest<Request>()[key];
    if (!value) throw new Error(`Route uses the current ${key} without requiring one`);
    return value;
  });

export const FromCustomer = fromRequest('customer');
export const FromStaff = fromRequest('staff');
