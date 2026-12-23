import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  businessDate,
  type AdminZone,
  type SlotExceptionInput,
  type SlotInput,
  type ZoneInput,
} from '@freshfactory/contracts';
import { AuditService, type AuditEntry, type Transaction } from '../audit/audit.service.js';
import { changedFields } from '../common/changes.js';
import { Clock } from '../common/clock.js';
import { fromDateColumn, toDateColumn } from '../common/dates.js';
import { orConflict } from '../common/unique.js';
import { PrismaService } from '../database/prisma.service.js';
import type { Actor } from '../staff/staff.service.js';

const PINCODE_TAKEN = 'A pincode was just added to another area. Reload and try again.';

@Injectable()
export class AdminDeliveryService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(Clock) private readonly clock: Clock,
  ) {}

  async listZones(): Promise<{ items: AdminZone[]; nextCursor: null }> {
    return { items: await this.load(this.prisma), nextCursor: null };
  }

  async getZone(id: string, tx: Transaction = this.prisma): Promise<AdminZone> {
    const [zone] = await this.load(tx, id);
    if (!zone) throw new NotFoundException('Delivery area not found.');
    return zone;
  }

  createZone(actor: Actor, input: ZoneInput): Promise<AdminZone> {
    const work = this.prisma.$transaction(async (tx) => {
      const { name, active, pincodes } = input;
      if (await tx.deliveryZone.findUnique({ where: { name } })) throw nameTaken();
      await this.checkPincodes(tx, pincodes);
      const { id } = await tx.deliveryZone.create({ data: { name, active } });
      await tx.zonePincode.createMany({
        data: pincodes.map((pincode) => ({ pincode, zoneId: id })),
      });
      await this.record(tx, actor, 'zone.created', 'delivery_zone', id, name, { after: input });
      return this.getZone(id, tx);
    });
    return orConflict(work, PINCODE_TAKEN);
  }

  updateZone(actor: Actor, id: string, input: ZoneInput): Promise<AdminZone> {
    const work = this.change(id, async (tx, zone) => {
      const changes = changedFields<ZoneInput>(zone, input);
      if (!changes) return;
      const { name, active, pincodes } = input;
      const sameName = await tx.deliveryZone.findUnique({ where: { name } });
      if (sameName && sameName.id !== id) throw nameTaken();
      await this.checkPincodes(tx, pincodes, id);
      await tx.deliveryZone.update({ where: { id }, data: { name, active } });
      await tx.zonePincode.deleteMany({ where: { zoneId: id, pincode: { notIn: pincodes } } });
      const added = pincodes.filter((pincode) => !zone.pincodes.includes(pincode));
      await tx.zonePincode.createMany({ data: added.map((pincode) => ({ pincode, zoneId: id })) });
      await this.record(tx, actor, 'zone.updated', 'delivery_zone', id, zone.name, changes);
    });
    return orConflict(work, PINCODE_TAKEN);
  }

  addSlot(actor: Actor, zoneId: string, input: SlotInput): Promise<AdminZone> {
    const work = this.change(zoneId, async (tx, zone) => {
      const { id } = await tx.deliverySlot.create({ data: { ...input, zoneId } });
      const label = `${zone.name}, ${input.name}`;
      await this.record(tx, actor, 'slot.created', 'delivery_slot', id, label, { after: input });
    });
    return orConflict(work, 'This area already has a slot with that name.');
  }

  async updateSlot(actor: Actor, id: string, input: SlotInput): Promise<AdminZone> {
    const work = this.change(await this.zoneOfSlot(id), async (tx, zone) => {
      const slot = zone.slots.find((s) => s.id === id)!;
      const changes = changedFields<SlotInput>(slot, input);
      if (!changes) return;
      await tx.deliverySlot.update({ where: { id }, data: input });
      const label = `${zone.name}, ${slot.name}`;
      await this.record(tx, actor, 'slot.updated', 'delivery_slot', id, label, changes);
    });
    return orConflict(work, 'This area already has a slot with that name.');
  }

  /** Null removes the exception, so the usual weekly rule applies again. */
  async setException(
    actor: Actor,
    slotId: string,
    date: string,
    input: SlotExceptionInput | null,
  ): Promise<AdminZone> {
    if (date < businessDate(this.clock.now())) {
      throw new BadRequestException('Choose today or a later date.');
    }
    return this.change(await this.zoneOfSlot(slotId), async (tx, zone) => {
      const slot = zone.slots.find((s) => s.id === slotId)!;
      const found = slot.exceptions.find((e) => e.date === date);
      const usual = { closed: false, capacity: null };
      const current = found ? { closed: found.closed, capacity: found.capacity } : usual;
      const changes = changedFields<{ closed: boolean; capacity: number | null }>(
        current,
        input ?? usual,
      );
      if (!changes) return;

      const key = { slotId, date: toDateColumn(date) };
      if (input) {
        await tx.slotException.upsert({
          where: { slotId_date: key },
          create: { ...key, ...input },
          update: input,
        });
      } else {
        await tx.slotException.delete({ where: { slotId_date: key } });
      }
      const label = `${zone.name}, ${slot.name}, ${date}`;
      await this.record(tx, actor, 'slot.date_changed', 'delivery_slot', slotId, label, changes);
    });
  }

  /** Locks the area, runs the change, and returns the area as it is afterwards. */
  private change(
    id: string,
    work: (tx: Transaction, zone: AdminZone) => Promise<void>,
  ): Promise<AdminZone> {
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM delivery_zone WHERE id = ${id} FOR UPDATE`;
      await work(tx, await this.getZone(id, tx));
      return this.getZone(id, tx);
    });
  }

  private async load(tx: Transaction, id?: string): Promise<AdminZone[]> {
    const today = toDateColumn(businessDate(this.clock.now()));
    const rows = await tx.deliveryZone.findMany({
      where: { id },
      orderBy: { name: 'asc' },
      include: {
        pincodes: { orderBy: { pincode: 'asc' } },
        slots: {
          orderBy: [{ startMinute: 'asc' }, { name: 'asc' }],
          include: { exceptions: { where: { date: { gte: today } }, orderBy: { date: 'asc' } } },
        },
      },
    });
    return rows.map((zone) => ({
      id: zone.id,
      name: zone.name,
      active: zone.active,
      pincodes: zone.pincodes.map((p) => p.pincode),
      slots: zone.slots.map((slot) => ({
        id: slot.id,
        name: slot.name,
        startMinute: slot.startMinute,
        endMinute: slot.endMinute,
        weekdays: slot.weekdays,
        capacity: slot.capacity,
        cutoffDaysBefore: slot.cutoffDaysBefore,
        cutoffMinute: slot.cutoffMinute,
        active: slot.active,
        exceptions: slot.exceptions.map((e) => ({
          date: fromDateColumn(e.date),
          closed: e.closed,
          capacity: e.capacity,
        })),
      })),
    }));
  }

  private async checkPincodes(tx: Transaction, pincodes: string[], zoneId?: string): Promise<void> {
    const taken = await tx.zonePincode.findFirst({
      where: { pincode: { in: pincodes }, zoneId: { not: zoneId } },
      include: { zone: true },
    });
    if (taken) {
      throw new ConflictException(`${taken.pincode} already belongs to ${taken.zone.name}.`);
    }
  }

  private async zoneOfSlot(id: string): Promise<string> {
    const slot = await this.prisma.deliverySlot.findUnique({ where: { id } });
    if (!slot) throw new NotFoundException('Slot not found.');
    return slot.zoneId;
  }

  private record(
    tx: Transaction,
    actor: Actor,
    action: string,
    entityType: string,
    entityId: string,
    entityLabel: string,
    changes: Pick<AuditEntry, 'before' | 'after'>,
  ): Promise<void> {
    return this.audit.record(tx, {
      actorId: actor.id,
      requestId: actor.requestId,
      action,
      entityType,
      entityId,
      entityLabel,
      ...changes,
    });
  }
}

const nameTaken = () => new ConflictException('A delivery area with this name already exists.');
