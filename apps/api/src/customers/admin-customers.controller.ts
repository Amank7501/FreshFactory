import { Controller, Get, Inject, NotFoundException, Param, Query } from '@nestjs/common';
import { ApiOkResponse, ApiTags } from '@nestjs/swagger';
import {
  adminCustomerSchema,
  adminCustomerSummarySchema,
  listOf,
  searchSchema,
  type AdminCustomer,
  type AdminCustomerSummary,
} from '@freshfactory/contracts';
import { z } from 'zod';
import { StaffOnly } from '../auth/access.js';
import { toOpenApi } from '../common/to-open-api.js';
import { ZodValidationPipe } from '../common/zod-validation.pipe.js';
import { PrismaService } from '../database/prisma.service.js';
import { summaryInclude, toOrderSummary } from '../orders/order-view.js';
import { customerMatches } from './customer-search.js';

const PAGE_SIZE = 50;
const RECENT_ORDERS = 20;
const querySchema = z.object({ search: searchSchema, cursor: z.string().max(100).optional() });

@ApiTags('Customer lookup')
@StaffOnly({ permission: 'customer.view' })
@Controller('admin/customers')
export class AdminCustomersController {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  @Get()
  @ApiOkResponse({ schema: toOpenApi(listOf(adminCustomerSummarySchema)) })
  async list(
    @Query(new ZodValidationPipe(querySchema)) { search, cursor }: z.infer<typeof querySchema>,
  ): Promise<{ items: AdminCustomerSummary[]; nextCursor: string | null }> {
    const rows = await this.prisma.customer.findMany({
      where: search ? customerMatches(search) : {},
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: PAGE_SIZE + 1,
      ...(cursor && { cursor: { id: cursor }, skip: 1 }),
      include: { _count: { select: { orders: true } } },
    });
    const page = rows.slice(0, PAGE_SIZE);
    return {
      items: page.map(({ id, name, email, phone, _count }) => ({
        id,
        name,
        email,
        phone,
        orders: _count.orders,
      })),
      nextCursor: rows.length > PAGE_SIZE ? page.at(-1)!.id : null,
    };
  }

  @Get(':id')
  @ApiOkResponse({ schema: toOpenApi(adminCustomerSchema) })
  async get(@Param('id') id: string): Promise<AdminCustomer> {
    const row = await this.prisma.customer.findUnique({
      where: { id },
      include: {
        _count: { select: { orders: true } },
        addresses: { orderBy: [{ isDefault: 'desc' }, { createdAt: 'asc' }] },
        orders: { orderBy: { placedAt: 'desc' }, take: RECENT_ORDERS, include: summaryInclude },
        tickets: { orderBy: { createdAt: 'desc' }, take: RECENT_ORDERS },
      },
    });
    if (!row) throw new NotFoundException('Customer not found.');
    return {
      id,
      name: row.name,
      email: row.email,
      phone: row.phone,
      orders: row._count.orders,
      joinedAt: row.createdAt.toISOString(),
      addresses: row.addresses.map((a) => ({
        id: a.id,
        recipientName: a.recipientName,
        phone: a.phone,
        line1: a.line1,
        line2: a.line2,
        landmark: a.landmark,
        city: a.city,
        pincode: a.pincode,
        deliveryNotes: a.deliveryNotes,
        isDefault: a.isDefault,
      })),
      recentOrders: row.orders.map(toOrderSummary),
      tickets: row.tickets.map(({ id: ticketId, number, status, createdAt }) => ({
        id: ticketId,
        number,
        status,
        createdAt: createdAt.toISOString(),
      })),
    };
  }
}
