import { ConflictException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import type { Address, AddressInput } from '@freshfactory/contracts';
import type { Transaction } from '../audit/audit.service.js';
import { PrismaService } from '../database/prisma.service.js';

const MAX_ADDRESSES = 20;

const select = {
  id: true,
  recipientName: true,
  phone: true,
  line1: true,
  line2: true,
  landmark: true,
  city: true,
  pincode: true,
  deliveryNotes: true,
  isDefault: true,
} as const;

/** Every query includes the customer ID, so another customer's address is simply not found. */
@Injectable()
export class AddressesService {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  async list(customerId: string): Promise<{ items: Address[]; nextCursor: null }> {
    const items = await this.prisma.address.findMany({
      where: { customerId },
      orderBy: [{ isDefault: 'desc' }, { createdAt: 'desc' }],
      select,
    });
    return { items, nextCursor: null };
  }

  create(customerId: string, input: AddressInput): Promise<Address> {
    return this.change(customerId, async (tx) => {
      const count = await tx.address.count({ where: { customerId } });
      if (count >= MAX_ADDRESSES) {
        throw new ConflictException(`You can save up to ${MAX_ADDRESSES} addresses.`);
      }
      const isDefault = input.isDefault || count === 0;
      if (isDefault) await this.clearDefault(tx, customerId);
      return tx.address.create({ data: { ...input, isDefault, customerId }, select });
    });
  }

  update(customerId: string, id: string, input: AddressInput): Promise<Address> {
    return this.change(customerId, async (tx) => {
      const current = await tx.address.findFirst({ where: { id, customerId } });
      if (!current) throw new NotFoundException('Address not found.');
      // The default moves only by choosing another one, so there is always one to deliver to.
      const isDefault = input.isDefault || current.isDefault;
      if (isDefault && !current.isDefault) await this.clearDefault(tx, customerId);
      return tx.address.update({ where: { id }, data: { ...input, isDefault }, select });
    });
  }

  remove(customerId: string, id: string): Promise<void> {
    return this.change(customerId, async (tx) => {
      const isUsed =
        (await tx.subscription.findFirst({
          where: { customerId, addressId: id, status: { not: 'CANCELLED' } },
        })) ??
        (await tx.subscriptionDelivery.findFirst({
          where: { subscription: { customerId }, addressId: id, status: 'PLANNED' },
        }));
      if (isUsed) {
        throw new ConflictException(
          'A plan delivers to this address. Change or cancel the plan first.',
        );
      }
      const { count } = await tx.address.deleteMany({ where: { id, customerId } });
      if (count === 0) throw new NotFoundException('Address not found.');
      const remaining = await tx.address.findMany({
        where: { customerId },
        orderBy: { createdAt: 'desc' },
      });
      const newest = remaining[0];
      if (newest && !remaining.some((address) => address.isDefault)) {
        await tx.address.update({ where: { id: newest.id }, data: { isDefault: true } });
      }
    });
  }

  /** Locks the customer row, so two simultaneous changes cannot both set a default. */
  private change<T>(customerId: string, work: (tx: Transaction) => Promise<T>): Promise<T> {
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM customer WHERE id = ${customerId} FOR UPDATE`;
      return work(tx);
    });
  }

  private async clearDefault(tx: Transaction, customerId: string): Promise<void> {
    await tx.address.updateMany({
      where: { customerId, isDefault: true },
      data: { isDefault: false },
    });
  }
}
