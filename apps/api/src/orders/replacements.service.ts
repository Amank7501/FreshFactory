import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  formatDate,
  isReplaceable,
  slotCutoff,
  type CreateReplacement,
  type OrderAddress,
  type OrderLink,
} from '@freshfactory/contracts';
import { AuditService, type Transaction } from '../audit/audit.service.js';
import { Clock } from '../common/clock.js';
import { fromDateColumn, toDateColumn } from '../common/dates.js';
import { PrismaService } from '../database/prisma.service.js';
import type { CustomerOrder, Prisma } from '../generated/prisma/client.js';
import { JobsService } from '../jobs/jobs.service.js';
import { SettingsService } from '../settings/settings.service.js';
import type { Actor } from '../staff/staff.service.js';
import { lockCustomer, lockProducts, lockZone, withinDailyLimits } from './capacity.js';
import { newNumber } from './numbers.js';
import { findOpenSlot } from './open-slot.js';
import { addEvent, notify } from './order-changes.js';
import { checkTicket } from './refund-requests.service.js';

type Original = Prisma.CustomerOrderGetPayload<{
  include: { items: true; replacements: { include: { items: true } } };
}>;

/** Sends items again as a real order that costs nothing, so it is prepared like any other. */
@Injectable()
export class ReplacementsService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(JobsService) private readonly jobs: JobsService,
    @Inject(SettingsService) private readonly settings: SettingsService,
    @Inject(Clock) private readonly clock: Clock,
  ) {}

  async create(
    actor: Actor & { id: string },
    originalId: string,
    input: CreateReplacement,
  ): Promise<OrderLink> {
    const found = await this.prisma.customerOrder.findUnique({ where: { id: originalId } });
    if (!found) throw new NotFoundException('Order not found.');
    const { bookingWindowDays } = await this.settings.getDelivery();
    const { customerId } = found;
    const { requestKey: checkoutKey, date, reason, ticketId } = input;

    const replacement = await this.prisma.$transaction(async (tx) => {
      await lockCustomer(tx, customerId);
      const repeated = await tx.customerOrder.findUnique({
        where: { customerId_checkoutKey: { customerId, checkoutKey } },
        select: { id: true, number: true },
      });
      if (repeated) return repeated;

      const original = await tx.customerOrder.findUniqueOrThrow({
        where: { id: originalId },
        include: {
          items: true,
          replacements: { where: { status: { not: 'CANCELLED' } }, include: { items: true } },
        },
      });
      if (!isReplaceable(original.status)) {
        throw new ConflictException('Only a packed or delivered order can be replaced.');
      }
      if (ticketId) await checkTicket(tx, ticketId, originalId);
      const items = chooseItems(original, input);

      const address = original.address as unknown as OrderAddress;
      const area = await tx.zonePincode.findUnique({ where: { pincode: address.pincode } });
      if (area) await lockZone(tx, area.zoneId);
      await lockProducts(tx, [...new Set(items.map((i) => i.productId))]);
      const now = this.clock.now();
      const slot = await findOpenSlot(tx, address.pincode, input, now, bookingWindowDays);
      if (!(await withinDailyLimits(tx, items, date, now))) {
        throw new ConflictException('Not enough is left on this date. Choose another one.');
      }

      const order = await tx.customerOrder.create({
        data: {
          number: newNumber('FF'),
          customerId,
          checkoutKey,
          status: 'CONFIRMED',
          replacementForId: originalId,
          slotId: slot.id,
          deliveryDate: toDateColumn(date),
          slotName: slot.name,
          startMinute: slot.startMinute,
          endMinute: slot.endMinute,
          cutoffAt: slotCutoff(slot, date),
          address: { ...address },
          subtotalPaise: 0,
          deliveryFeePaise: 0,
          totalPaise: 0,
          placedAt: now,
          payBy: now,
          items: { create: items },
        },
      });
      const { id, number } = order;
      await this.tell(tx, actor, original, order, reason, now, ticketId);
      return { id, number };
    });
    this.jobs.wake();
    return replacement;
  }

  private async tell(
    tx: Transaction,
    actor: Actor & { id: string },
    original: Original,
    order: CustomerOrder,
    reason: string,
    now: Date,
    ticketId?: string,
  ): Promise<void> {
    const info = { staffId: actor.id, reason };
    await addEvent(tx, order.id, 'REPLACEMENT_PLACED', now, info);
    await addEvent(tx, original.id, 'REPLACEMENT_SENT', now, info);
    const day = formatDate(fromDateColumn(order.deliveryDate));
    await notify(
      tx,
      order,
      now,
      `A free replacement for order ${original.number}`,
      `Your replacement is order ${order.number}. It costs nothing and arrives on ${day}, ${order.slotName}.`,
      ticketId,
    );
    await this.audit.record(tx, {
      actorId: actor.id,
      requestId: actor.requestId,
      action: 'order.replaced',
      entityType: 'customer_order',
      entityId: original.id,
      entityLabel: original.number,
      reason,
      after: { replacement: order.number },
    });
  }
}

/** Allows only what was in the original, less what has already been replaced. */
function chooseItems(original: Original, { items }: CreateReplacement) {
  if (new Set(items.map((i) => i.packId)).size !== items.length) {
    throw new BadRequestException('Each item can be listed once.');
  }
  const replaced = original.replacements.flatMap((r) => r.items);
  return items.map(({ packId, quantity }) => {
    const source = original.items.find((i) => i.variantId === packId);
    if (!source) throw new BadRequestException('This item was not in the order.');
    const earlier = replaced
      .filter((i) => i.variantId === packId)
      .reduce((sum, i) => sum + i.quantity, 0);
    if (quantity > source.quantity - earlier) {
      throw new ConflictException(
        `${source.productName}: only ${source.quantity - earlier} left to replace.`,
      );
    }
    const { productId, variantId, productName, sku, size, unit } = source;
    return { productId, variantId, productName, sku, size, unit, quantity, pricePaise: 0 };
  });
}
