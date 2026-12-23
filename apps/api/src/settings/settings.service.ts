import { Inject, Injectable } from '@nestjs/common';
import { deliverySettingsSchema, type DeliverySettings } from '@freshfactory/contracts';
import { AuditService } from '../audit/audit.service.js';
import { changedFields } from '../common/changes.js';
import { PrismaService } from '../database/prisma.service.js';
import type { Actor } from '../staff/staff.service.js';

const BOOKING_WINDOW = 'booking_window_days';
const DEFAULT_WINDOW_DAYS = 7;

@Injectable()
export class SettingsService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {}

  async getDelivery(): Promise<DeliverySettings> {
    const row = await this.prisma.appSetting.findUnique({ where: { key: BOOKING_WINDOW } });
    const parsed = deliverySettingsSchema.safeParse({ bookingWindowDays: row?.value });
    return parsed.success ? parsed.data : { bookingWindowDays: DEFAULT_WINDOW_DAYS };
  }

  async updateDelivery(actor: Actor, next: DeliverySettings): Promise<DeliverySettings> {
    const changes = changedFields(await this.getDelivery(), next);
    if (!changes) return next;
    await this.prisma.$transaction(async (tx) => {
      await tx.appSetting.upsert({
        where: { key: BOOKING_WINDOW },
        create: {
          key: BOOKING_WINDOW,
          value: next.bookingWindowDays,
          description: 'How many days ahead customers can see',
        },
        update: { value: next.bookingWindowDays },
      });
      await this.audit.record(tx, {
        actorId: actor.id,
        requestId: actor.requestId,
        action: 'delivery.settings_updated',
        entityType: 'app_setting',
        entityId: BOOKING_WINDOW,
        entityLabel: 'Delivery settings',
        ...changes,
      });
    });
    return next;
  }
}
