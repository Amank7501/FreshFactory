import { ConflictException } from '@nestjs/common';
import { Prisma } from '../generated/prisma/client.js';

/** Turns a database "already exists" error into a clear message, even when two requests race. */
export async function orConflict<T>(work: Promise<T>, message: string): Promise<T> {
  try {
    return await work;
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
      throw new ConflictException(message);
    }
    throw error;
  }
}
