import { BadRequestException, ConflictException, Inject, Injectable } from '@nestjs/common';
import { milkNeeded, type ConfirmSupply, type Demand } from '@freshfactory/contracts';
import { AuditService, type Transaction } from '../audit/audit.service.js';
import { Clock } from '../common/clock.js';
import { fromDateColumn, toDateColumn } from '../common/dates.js';
import { orConflict } from '../common/unique.js';
import { PrismaService } from '../database/prisma.service.js';
import { lockZone } from '../orders/capacity.js';
import { SettingsService } from '../settings/settings.service.js';
import type { Actor } from '../staff/staff.service.js';

type DemandSlot = Demand['slots'][number];

/** Demand is counted from real orders and plans each time. A confirmed supply plan is a record. */
@Injectable()
export class SupplyService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(SettingsService) private readonly settings: SettingsService,
    @Inject(Clock) private readonly clock: Clock,
  ) {}

  async demand(date: string, tx: Transaction = this.prisma): Promise<Demand> {
    const { bufferPercent } = await this.settings.getSubscriptions();
    const deliveryDate = toDateColumn(date);
    const slotSelect = { include: { zone: { select: { name: true } } } };
    const [orders, planned, supplyPlans] = await Promise.all([
      tx.customerOrder.findMany({
        where: { deliveryDate, status: { in: ['CONFIRMED', 'PREPARING', 'PACKED', 'DELIVERED'] } },
        select: {
          planDeliveryId: true,
          cutoffAt: true,
          slot: slotSelect,
          items: { include: { product: { select: { milkMlPerMeasure: true } } } },
        },
      }),
      tx.subscriptionDelivery.findMany({
        where: { date: deliveryDate, status: 'PLANNED' },
        select: {
          quantity: true,
          problem: true,
          cutoffAt: true,
          slot: slotSelect,
          subscription: { select: { variant: { include: { product: true } } } },
        },
      }),
      tx.supplyPlan.findMany({
        where: { date: deliveryDate },
        orderBy: { version: 'asc' },
        include: {
          slot: slotSelect,
          confirmedBy: { select: { name: true } },
          lines: { orderBy: { productName: 'asc' } },
        },
      }),
    ]);

    const now = this.clock.now();
    const slots = new Map<string, DemandSlot>();
    const slotOf = (slot: (typeof orders)[number]['slot'], cutoffAt: Date): DemandSlot => {
      const found = slots.get(slot.id);
      if (found) {
        // Orders keep the cutoff they were placed with, so the latest one decides.
        if (cutoffAt.toISOString() > found.cutoffAt) found.cutoffAt = cutoffAt.toISOString();
        found.isFinal &&= cutoffAt <= now;
        return found;
      }
      const created: DemandSlot = {
        slotId: slot.id,
        zoneName: slot.zone.name,
        slotName: slot.name,
        startMinute: slot.startMinute,
        endMinute: slot.endMinute,
        cutoffAt: cutoffAt.toISOString(),
        isFinal: cutoffAt <= now,
        products: [],
        supplyPlan: null,
      };
      slots.set(slot.id, created);
      return created;
    };
    const add = (
      slot: DemandSlot,
      product: Omit<DemandSlot['products'][number], 'fromPlans' | 'fromOrders'>,
      source: 'fromPlans' | 'fromOrders',
      amount: number,
    ) => {
      let line = slot.products.find((p) => p.productId === product.productId);
      if (!line) {
        line = { ...product, fromPlans: 0, fromOrders: 0 };
        slot.products.push(line);
      }
      line[source] += amount;
    };

    for (const order of orders) {
      const slot = slotOf(order.slot, order.cutoffAt);
      for (const item of order.items) {
        const { productId, productName: name, unit } = item;
        const { milkMlPerMeasure } = item.product;
        const source = order.planDeliveryId ? 'fromPlans' : 'fromOrders';
        add(slot, { productId, name, unit, milkMlPerMeasure }, source, item.size * item.quantity);
      }
    }
    for (const { quantity, problem, cutoffAt, slot: row, subscription } of planned) {
      const slot = slotOf(row, cutoffAt);
      // It may still become an order in the next minute, or be missed.
      slot.isFinal = false;
      if (problem) continue;
      const { size, product } = subscription.variant;
      const { id: productId, name, unit, milkMlPerMeasure } = product;
      add(slot, { productId, name, unit, milkMlPerMeasure }, 'fromPlans', size * quantity);
    }
    for (const plan of supplyPlans) {
      // With every order cancelled since, only the record is left to show.
      const slot = slots.get(plan.slot.id) ?? slotOf(plan.slot, plan.confirmedAt);
      slot.supplyPlan = {
        version: plan.version,
        bufferPercent: plan.bufferPercent,
        confirmedBy: plan.confirmedBy.name,
        confirmedAt: plan.confirmedAt.toISOString(),
        lines: plan.lines.map((line) => ({
          productId: line.productId,
          name: line.productName,
          unit: line.unit,
          amount: line.amount,
          milkMlPerMeasure: line.milkMlPerMeasure,
          adjustmentMl: line.adjustmentMl,
          reason: line.reason,
          milkMl: line.milkMl,
        })),
      };
    }
    for (const slot of slots.values()) {
      slot.products.sort((a, b) => a.name.localeCompare(b.name));
    }
    return {
      date: fromDateColumn(deliveryDate),
      bufferPercent,
      slots: [...slots.values()].sort(
        (a, b) => a.startMinute - b.startMinute || a.zoneName.localeCompare(b.zoneName),
      ),
    };
  }

  /** Saves the figures as they are now. Customer orders are never changed. */
  async confirm(actor: Actor & { id: string }, input: ConfirmSupply): Promise<Demand> {
    const { date, slotId, version, bufferPercent, adjustments } = input;
    const work = this.prisma.$transaction(async (tx) => {
      const found = await tx.deliverySlot.findUnique({
        where: { id: slotId },
        include: { zone: true },
      });
      if (!found) throw new BadRequestException('Choose a delivery time.');
      await lockZone(tx, found.zoneId);
      const slot = (await this.demand(date, tx)).slots.find((s) => s.slotId === slotId);
      if (!slot) throw new ConflictException('There is nothing to supply for this delivery.');
      if (!slot.isFinal) throw new ConflictException('Orders can still change until the cutoff.');
      if ((slot.supplyPlan?.version ?? 0) !== version) {
        throw new ConflictException('Someone has already confirmed this. Reload and check it.');
      }
      const changes = new Map(adjustments.map((a) => [a.productId, a]));
      if (adjustments.some((a) => !slot.products.some((p) => p.productId === a.productId))) {
        throw new BadRequestException('A corrected product is not part of this delivery.');
      }
      const lines = slot.products.map((product) => {
        const { productId, name: productName, unit, milkMlPerMeasure } = product;
        const amount = product.fromPlans + product.fromOrders;
        const change = changes.get(productId);
        const needed =
          milkMlPerMeasure === null
            ? null
            : milkNeeded(amount, unit, milkMlPerMeasure, bufferPercent);
        if (change && needed === null) {
          throw new BadRequestException(`Set how much milk ${productName} needs first.`);
        }
        const milkMl = needed === null ? null : needed + (change?.ml ?? 0);
        if (milkMl !== null && milkMl < 0) {
          throw new BadRequestException(`${productName}: the milk cannot be below zero.`);
        }
        return {
          productId,
          productName,
          unit,
          amount,
          milkMlPerMeasure,
          adjustmentMl: change?.ml ?? 0,
          reason: change?.reason,
          milkMl,
        };
      });
      const plan = await tx.supplyPlan.create({
        data: {
          slotId,
          date: toDateColumn(date),
          version: version + 1,
          bufferPercent,
          confirmedById: actor.id,
          confirmedAt: this.clock.now(),
          lines: { create: lines },
        },
      });
      await this.audit.record(tx, {
        actorId: actor.id,
        requestId: actor.requestId,
        action: 'supply.confirmed',
        entityType: 'supply_plan',
        entityId: plan.id,
        entityLabel: `${found.zone.name}, ${found.name}, ${date}`,
        after: {
          version: plan.version,
          bufferPercent,
          milkMl: lines.reduce((sum, line) => sum + (line.milkMl ?? 0), 0),
        },
      });
    });
    await orConflict(work, 'Someone has already confirmed this. Reload and check it.');
    return this.demand(date);
  }
}
