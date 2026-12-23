import { Inject, Injectable } from '@nestjs/common';
import {
  addDays,
  businessDate,
  slotCutoff,
  slotProblem,
  type DeliveryOptions,
} from '@freshfactory/contracts';
import { Clock } from '../common/clock.js';
import { fromDateColumn, toDateColumn } from '../common/dates.js';
import { PrismaService } from '../database/prisma.service.js';
import { bookedPlaces, dayKey } from '../orders/capacity.js';
import { SettingsService } from '../settings/settings.service.js';

/** Answers where and when we deliver, without revealing capacity. */
@Injectable()
export class DeliveryService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(SettingsService) private readonly settings: SettingsService,
    @Inject(Clock) private readonly clock: Clock,
  ) {}

  async isServed(pincode: string): Promise<{ pincode: string; served: boolean }> {
    const count = await this.prisma.zonePincode.count({
      where: { pincode, zone: { active: true } },
    });
    return { pincode, served: count > 0 };
  }

  async options(pincode: string): Promise<DeliveryOptions> {
    const now = this.clock.now();
    const { bookingWindowDays } = await this.settings.getDelivery();
    const firstDate = addDays(businessDate(now), 1);
    const dates = Array.from({ length: bookingWindowDays }, (_, i) => addDays(firstDate, i));

    const area = await this.prisma.zonePincode.findFirst({
      where: { pincode, zone: { active: true } },
      include: {
        zone: {
          include: {
            slots: {
              where: { active: true },
              orderBy: { startMinute: 'asc' },
              include: { exceptions: { where: { date: { in: dates.map(toDateColumn) } } } },
            },
          },
        },
      },
    });
    if (!area) return { pincode, served: false, dates: [] };
    const slotIds = area.zone.slots.map((slot) => slot.id);
    const booked = await bookedPlaces(this.prisma, slotIds, dates, now);

    return {
      pincode,
      served: true,
      dates: dates.map((date) => ({
        date,
        slots: area.zone.slots.map((slot) => ({
          id: slot.id,
          name: slot.name,
          startMinute: slot.startMinute,
          endMinute: slot.endMinute,
          cutoffAt: slotCutoff(slot, date).toISOString(),
          reason: slotProblem({
            slot,
            exception: slot.exceptions.find((e) => fromDateColumn(e.date) === date),
            date,
            now,
            booked: booked.get(dayKey(slot.id, date)) ?? 0,
          }),
        })),
      })),
    };
  }
}
