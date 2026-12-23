import { Injectable, type PipeTransform } from '@nestjs/common';
import type { ErrorDetail } from '@freshfactory/contracts';
import type { z } from 'zod';

export class ValidationError extends Error {
  constructor(readonly details: ErrorDetail[]) {
    super('Some fields are invalid.');
  }
}

/** Usage: `@Body(new ZodValidationPipe(schema)) body: z.infer<typeof schema>` */
@Injectable()
export class ZodValidationPipe<T extends z.ZodType> implements PipeTransform<unknown, z.infer<T>> {
  constructor(private readonly schema: T) {}

  transform(value: unknown): z.infer<T> {
    const result = this.schema.safeParse(value);
    if (result.success) return result.data;
    throw new ValidationError(
      result.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
    );
  }
}
