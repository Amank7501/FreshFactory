import { ConflictException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import type { Customer, UpdateCustomer } from '@freshfactory/contracts';
import { PrismaService } from '../database/prisma.service.js';

/** Change this whenever the published terms or privacy notice change. */
export const TERMS_VERSION = 'draft-1';

@Injectable()
export class CustomersService {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  async get(id: string): Promise<Customer> {
    const customer = await this.prisma.customer.findUnique({
      where: { id },
      include: { consents: { where: { termsVersion: TERMS_VERSION } } },
    });
    if (!customer) throw new NotFoundException('Account not found.');
    const { email, name, phone, consents } = customer;
    return { id, email, name, phone, termsAccepted: consents.length > 0 };
  }

  async update(id: string, data: UpdateCustomer): Promise<Customer> {
    await this.prisma.customer.update({ where: { id }, data });
    return this.get(id);
  }

  async acceptTerms(customerId: string, termsVersion: string): Promise<Customer> {
    if (termsVersion !== TERMS_VERSION) {
      throw new ConflictException('The terms have changed. Reload the page and read them again.');
    }
    await this.prisma.customerConsent.upsert({
      where: { customerId_termsVersion: { customerId, termsVersion } },
      create: { customerId, termsVersion },
      update: {},
    });
    return this.get(customerId);
  }
}
