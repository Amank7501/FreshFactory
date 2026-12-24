import { NotFoundException } from '@nestjs/common';
import type { Transaction } from '../audit/audit.service.js';

/** Changes to one farmer's milk, rates and money happen one after another. */
export async function lockFarmer(tx: Transaction, id: string) {
  await tx.$queryRaw`SELECT id FROM farmer WHERE id = ${id} FOR UPDATE`;
  const farmer = await tx.farmer.findUnique({ where: { id } });
  if (!farmer) throw new NotFoundException('Farmer not found.');
  return farmer;
}
