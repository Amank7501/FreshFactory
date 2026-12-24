import { z } from 'zod';
import { emailSchema, nameSchema } from './common.js';

export const staffRoles = [
  'OWNER_ADMIN',
  'OPERATIONS_MANAGER',
  'QC_OPERATOR',
  'DELIVERY_PARTNER',
  'SUPPORT',
] as const;
export const staffRoleSchema = z.enum(staffRoles);
export type StaffRole = z.infer<typeof staffRoleSchema>;

export const staffRoleLabels: Record<StaffRole, string> = {
  OWNER_ADMIN: 'Owner/Admin',
  OPERATIONS_MANAGER: 'Operations Manager',
  QC_OPERATOR: 'QC Operator',
  DELIVERY_PARTNER: 'Delivery Partner',
  SUPPORT: 'Support',
};

export const permissions = [
  'staff.manage',
  'audit.view',
  'customer.view',
  'catalogue.view',
  'catalogue.manage',
  /** Daily product limits. */
  'catalogue.limits',
  'delivery.view',
  'delivery.manage',
  /** Closing a slot or changing its capacity for one date. */
  'delivery.exceptions',
  'orders.view',
  /** Cancelling an order and returning the money. */
  'orders.cancel',
  'orders.settings',
  /** Moving orders through preparation. */
  'orders.prepare',
  /** Sending items again for free. */
  'orders.replace',
  /** Answering tickets and asking for refunds. */
  'tickets.handle',
  /** Deciding refund requests. Approving one sends money. */
  'refunds.approve',
  'sales.view',
  /** Skipping, pausing or cancelling a customer's plan. */
  'plans.change',
  /** Seeing demand, setting milk figures and confirming supply plans. */
  'supply.plan',
  'balance.adjust',
  /** Seeing farmers and milk collections, without documents, rates or payment details. */
  'farmers.view',
  /** Changing farmers and opening their documents. */
  'farmers.manage',
  'milk.record',
  /** Accepting, holding or rejecting milk. */
  'milk.decide',
  /** Seeing rates and settlements, and preparing a settlement. */
  'settlements.prepare',
  /** Setting rates and acceptance limits, approving settlements and marking them as paid. */
  'settlements.approve',
  /** Seeing and changing a farmer's bank or UPI details. */
  'farmers.payment',
  /** Seeing batches, stock, tests and recalls, and tracing. */
  'batches.view',
  /** Recording batches, packs, stock changes and test results, holding packs and starting a recall. */
  'batches.record',
  /** Releasing and rejecting packs. */
  'batches.release',
  /** Recording which packs went into which orders. */
  'batches.link',
  /** Setting materials, recipes, storage places and stock warnings. */
  'stock.manage',
  /** Setting tests, limits, shelf life and processors. */
  'quality.manage',
  /** Messaging customers about a recall and closing it. */
  'recalls.close',
] as const;
export type Permission = (typeof permissions)[number];

const permissionsByRole: Record<StaffRole, readonly Permission[]> = {
  OWNER_ADMIN: permissions,
  OPERATIONS_MANAGER: [
    'customer.view',
    'catalogue.view',
    'catalogue.limits',
    'delivery.view',
    'delivery.exceptions',
    'orders.view',
    'orders.prepare',
    'orders.replace',
    'tickets.handle',
    'plans.change',
    'supply.plan',
    'farmers.view',
    'farmers.manage',
    'milk.record',
    'settlements.prepare',
    'batches.view',
    'batches.record',
    'batches.link',
    'stock.manage',
  ],
  QC_OPERATOR: [
    'farmers.view',
    'milk.record',
    'milk.decide',
    'batches.view',
    'batches.record',
    'batches.release',
  ],
  DELIVERY_PARTNER: [],
  SUPPORT: [
    'customer.view',
    'catalogue.view',
    'delivery.view',
    'orders.view',
    'tickets.handle',
    'plans.change',
  ],
};

/** The API enforces this. The admin app only uses it to hide what a person cannot open. */
export function hasPermission(role: StaffRole, permission: Permission): boolean {
  return permissionsByRole[role].includes(permission);
}

export const staffPasswordSchema = z
  .string()
  .min(12, 'Use at least 12 characters.')
  .max(128, 'Use 128 characters or fewer.');

export const staffSchema = z.object({
  id: z.string(),
  name: z.string(),
  email: z.string(),
  role: staffRoleSchema,
  active: z.boolean(),
  twoFactorEnabled: z.boolean(),
});
export type Staff = z.infer<typeof staffSchema>;

export const reasonSchema = z.string().trim().min(3, 'Give a short reason.').max(300);

export const updateStaffSchema = z
  .object({
    role: staffRoleSchema.optional(),
    active: z.boolean().optional(),
    reason: reasonSchema,
  })
  .refine((v) => v.role !== undefined || v.active !== undefined, 'Nothing to change.');
export type UpdateStaff = z.infer<typeof updateStaffSchema>;

export const resetTwoFactorSchema = z.object({ reason: reasonSchema });

export const createInvitationSchema = z.object({ email: emailSchema, role: staffRoleSchema });
export type CreateInvitation = z.infer<typeof createInvitationSchema>;

export const invitationSchema = z.object({
  id: z.string(),
  email: z.string(),
  role: staffRoleSchema,
  expiresAt: z.iso.datetime(),
});
export type Invitation = z.infer<typeof invitationSchema>;

export const invitationTokenSchema = z.object({ token: z.string().min(1).max(200) });
export const invitationPreviewSchema = z.object({ email: z.string(), role: staffRoleSchema });

export const acceptInvitationSchema = z.object({
  token: z.string().min(1).max(200),
  name: nameSchema,
  password: staffPasswordSchema,
});
export type AcceptInvitation = z.infer<typeof acceptInvitationSchema>;
