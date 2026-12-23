import { Inject, Injectable } from '@nestjs/common';
import {
  addDays,
  businessDate,
  businessInstant,
  type Dashboard,
  type DashboardDay,
  type Sales,
  type SalesRange,
} from '@freshfactory/contracts';
import { Clock } from '../common/clock.js';
import { toDateColumn } from '../common/dates.js';
import { PrismaService } from '../database/prisma.service.js';

/** Plan deliveries become orders within a minute or two of the cutoff. */
const LATE_MS = 10 * 60_000;

/** Every number is counted from the real records when asked, so it cannot drift from them. */
@Injectable()
export class DashboardService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(Clock) private readonly clock: Clock,
  ) {}

  async overview(): Promise<Dashboard> {
    const now = this.clock.now();
    const today = businessDate(now);
    const { customerOrder, ticket, refundRequest, refund } = this.prisma;
    const unsolved = { status: { not: 'SOLVED' as const } };
    const [
      todayWork,
      tomorrowWork,
      awaitingPayment,
      overdue,
      openTickets,
      urgentTickets,
      refundRequests,
      delayedRefunds,
      balanceReturns,
      lateDeliveries,
    ] = await Promise.all([
      this.day(today),
      this.day(addDays(today, 1)),
      customerOrder.count({ where: { status: 'AWAITING_PAYMENT', payBy: { gt: now } } }),
      customerOrder.count({
        where: {
          deliveryDate: { lt: toDateColumn(today) },
          status: { in: ['CONFIRMED', 'PREPARING', 'PACKED'] },
        },
      }),
      ticket.count({ where: unsolved }),
      ticket.count({ where: { ...unsolved, urgent: true } }),
      refundRequest.count({ where: { status: 'PENDING' } }),
      refund.count({ where: { status: 'FAILED' } }),
      this.prisma.balanceReturn.count({ where: { status: 'PENDING' } }),
      this.prisma.subscriptionDelivery.count({
        where: { status: 'PLANNED', cutoffAt: { lt: new Date(now.getTime() - LATE_MS) } },
      }),
    ]);
    return {
      today: todayWork,
      tomorrow: tomorrowWork,
      awaitingPayment,
      overdue,
      openTickets,
      urgentTickets,
      refundRequests,
      delayedRefunds,
      balanceReturns,
      lateDeliveries,
    };
  }

  /**
   * Orders paid and refunds completed between two dates, both included. A plan delivery counts when
   * it is charged. Money added to a balance is not a sale.
   */
  async sales({ from, to }: SalesRange): Promise<Sales> {
    const range = { gte: businessInstant(from, 0), lt: businessInstant(addDays(to, 1), 0) };
    const { ledgerEntry } = this.prisma;
    const [paid, returned, charged, givenBack, balances] = await Promise.all([
      this.prisma.payment.aggregate({
        where: { status: 'PAID', paidAt: range, orderId: { not: null } },
        _count: true,
        _sum: { amountPaise: true },
      }),
      this.prisma.refund.aggregate({
        where: { status: 'COMPLETED', completedAt: range, payment: { orderId: { not: null } } },
        _count: true,
        _sum: { amountPaise: true },
      }),
      ledgerEntry.aggregate({
        where: { type: 'DELIVERY', createdAt: range },
        _count: true,
        _sum: { amountPaise: true },
      }),
      ledgerEntry.aggregate({
        where: { type: 'DELIVERY_RETURN', createdAt: range },
        _count: true,
        _sum: { amountPaise: true },
      }),
      ledgerEntry.aggregate({ where: { account: 'BALANCE' }, _sum: { amountPaise: true } }),
    ]);
    const salesPaise = (paid._sum.amountPaise ?? 0) - (charged._sum.amountPaise ?? 0);
    const refundsPaise = (returned._sum.amountPaise ?? 0) + (givenBack._sum.amountPaise ?? 0);
    return {
      from,
      to,
      payments: paid._count + charged._count,
      salesPaise,
      refunds: returned._count + givenBack._count,
      refundsPaise,
      netPaise: salesPaise - refundsPaise,
      balancesPaise: balances._sum.amountPaise ?? 0,
    };
  }

  private async day(date: string): Promise<DashboardDay> {
    const rows = await this.prisma.$queryRaw<
      {
        slotId: string;
        zoneId: string;
        zoneName: string;
        slotName: string;
        startMinute: number;
        status: string;
        total: number;
      }[]
    >`
      SELECT s.id AS "slotId", z.id AS "zoneId", z.name AS "zoneName", s.name AS "slotName",
        s.start_minute AS "startMinute", o.status::text AS status, count(*)::int AS total
      FROM customer_order o
        JOIN delivery_slot s ON s.id = o.slot_id
        JOIN delivery_zone z ON z.id = s.zone_id
      WHERE o.delivery_date = ${date}::date
        AND o.status::text IN ('CONFIRMED', 'PREPARING', 'PACKED', 'DELIVERED', 'CANCELLED')
      GROUP BY s.id, z.id, o.status
      ORDER BY s.start_minute, z.name, s.id`;

    const none = { confirmed: 0, preparing: 0, packed: 0, delivered: 0 };
    const day: DashboardDay = { date, ...none, cancelled: 0, slots: [] };
    for (const { status, total, ...slot } of rows) {
      if (status === 'CANCELLED') {
        day.cancelled += total;
        continue;
      }
      const key = status.toLowerCase() as keyof typeof none;
      let line = day.slots.find((s) => s.slotId === slot.slotId);
      if (!line) {
        line = { ...slot, ...none };
        day.slots.push(line);
      }
      line[key] += total;
      day[key] += total;
    }
    return day;
  }
}
