import { Inject, Injectable } from '@nestjs/common';
import {
  collectionSettingsSchema,
  deliverySettingsSchema,
  orderSettingsSchema,
  type CollectionSettings,
  type DeliverySettings,
  supportSettingsSchema,
  type OrderSettings,
  type SupportSettings,
  subscriptionSettingsSchema,
  type SubscriptionSettings,
  stockSettingsSchema,
  type StockSettings,
} from '@freshfactory/contracts';
import { AuditService, type AuditEntry } from '../audit/audit.service.js';
import { changedFields } from '../common/changes.js';
import { PrismaService } from '../database/prisma.service.js';
import type { Prisma } from '../generated/prisma/client.js';
import type { Actor } from '../staff/staff.service.js';

const BOOKING_WINDOW = 'booking_window_days';
const DEFAULT_WINDOW_DAYS = 7;
const ORDERS = 'order_settings';
/** Used until an Owner/Admin saves other values. */
const DEFAULT_ORDERS: OrderSettings = {
  deliveryFeePaise: 0,
  minOrderPaise: 0,
  paymentMinutes: 15,
  maxQuantity: 20,
};

const SUPPORT = 'support_settings';
const DEFAULT_SUPPORT: SupportSettings = {
  reportDays: 7,
  reopenDays: 7,
  maxPhotos: 3,
  maxPhotoMb: 5,
  photoRetentionDays: 180,
};

const SUBSCRIPTIONS = 'subscription_settings';
const DEFAULT_SUBSCRIPTIONS: SubscriptionSettings = {
  minTopUpPaise: 100_00,
  maxTopUpPaise: 5000_00,
  maxBalancePaise: 10_000_00,
  lowBalanceDeliveries: 3,
  maxMissed: 3,
  maxPauseDays: 60,
  bufferPercent: 5,
};

const COLLECTION = 'collection_settings';
/** The limits decide whether milk is safe to use, so there is no default for them. */
const DEFAULT_COLLECTION: CollectionSettings = {
  maxTemperature: null,
  minFat: null,
  maxFat: null,
  minSnf: null,
  maxSnf: null,
  periodDays: 10,
  documentWarningDays: 30,
};

const STOCK = 'stock_settings';
const DEFAULT_STOCK: StockSettings = { expiryWarningDays: 2, planDays: 7 };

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
    if (changes) {
      await this.save(actor, 'delivery.settings_updated', 'Delivery settings', changes, {
        key: BOOKING_WINDOW,
        value: next.bookingWindowDays,
        description: 'How many days ahead customers can see',
      });
    }
    return next;
  }

  async getOrders(): Promise<OrderSettings> {
    const row = await this.prisma.appSetting.findUnique({ where: { key: ORDERS } });
    return orderSettingsSchema.safeParse(row?.value).data ?? DEFAULT_ORDERS;
  }

  async updateOrders(actor: Actor, next: OrderSettings): Promise<OrderSettings> {
    const changes = changedFields(await this.getOrders(), next);
    if (changes) {
      await this.save(actor, 'order.settings_updated', 'Order settings', changes, {
        key: ORDERS,
        value: next,
        description: 'Delivery fee, smallest order, time to pay and largest quantity',
      });
    }
    return next;
  }

  async getSupport(): Promise<SupportSettings> {
    const row = await this.prisma.appSetting.findUnique({ where: { key: SUPPORT } });
    return supportSettingsSchema.safeParse(row?.value).data ?? DEFAULT_SUPPORT;
  }

  async updateSupport(actor: Actor, next: SupportSettings): Promise<SupportSettings> {
    const changes = changedFields(await this.getSupport(), next);
    if (changes) {
      await this.save(actor, 'support.settings_updated', 'Support settings', changes, {
        key: SUPPORT,
        value: next,
        description: 'How long problems can be reported, and ticket photo limits',
      });
    }
    return next;
  }

  async getSubscriptions(): Promise<SubscriptionSettings> {
    const row = await this.prisma.appSetting.findUnique({ where: { key: SUBSCRIPTIONS } });
    return subscriptionSettingsSchema.safeParse(row?.value).data ?? DEFAULT_SUBSCRIPTIONS;
  }

  async updateSubscriptions(
    actor: Actor,
    next: SubscriptionSettings,
  ): Promise<SubscriptionSettings> {
    const changes = changedFields(await this.getSubscriptions(), next);
    if (changes) {
      await this.save(actor, 'subscription.settings_updated', 'Plan settings', changes, {
        key: SUBSCRIPTIONS,
        value: next,
        description: 'Balance limits, low balance rules, longest pause and milk buffer',
      });
    }
    return next;
  }

  async getCollection(): Promise<CollectionSettings> {
    const row = await this.prisma.appSetting.findUnique({ where: { key: COLLECTION } });
    return collectionSettingsSchema.safeParse(row?.value).data ?? DEFAULT_COLLECTION;
  }

  async updateCollection(actor: Actor, next: CollectionSettings): Promise<CollectionSettings> {
    const changes = changedFields(await this.getCollection(), next);
    if (changes) {
      await this.save(actor, 'milk.settings_updated', 'Milk settings', changes, {
        key: COLLECTION,
        value: next,
        description: 'Limits for accepting milk, settlement period and document warning',
      });
    }
    return next;
  }

  async getStock(): Promise<StockSettings> {
    const row = await this.prisma.appSetting.findUnique({ where: { key: STOCK } });
    return stockSettingsSchema.safeParse(row?.value).data ?? DEFAULT_STOCK;
  }

  async updateStock(actor: Actor, next: StockSettings): Promise<StockSettings> {
    const changes = changedFields(await this.getStock(), next);
    if (changes) {
      await this.save(actor, 'stock.settings_updated', 'Stock settings', changes, {
        key: STOCK,
        value: next,
        description: 'When packs count as expiring soon, and days in the production plan',
      });
    }
    return next;
  }

  private async save(
    actor: Actor,
    action: string,
    entityLabel: string,
    changes: Pick<AuditEntry, 'before' | 'after'>,
    setting: { key: string; value: Prisma.InputJsonValue; description: string },
  ): Promise<void> {
    const { key, value } = setting;
    await this.prisma.$transaction(async (tx) => {
      await tx.appSetting.upsert({ where: { key }, create: setting, update: { value } });
      await this.audit.record(tx, {
        actorId: actor.id,
        requestId: actor.requestId,
        action,
        entityType: 'app_setting',
        entityId: key,
        entityLabel,
        ...changes,
      });
    });
  }
}
