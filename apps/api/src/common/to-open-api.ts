import type { ApiResponseSchemaHost } from '@nestjs/swagger';
import { z } from 'zod';

/** Lets the API docs reuse the same Zod schemas as the web apps. */
export function toOpenApi(schema: z.ZodType): ApiResponseSchemaHost['schema'] {
  return z.toJSONSchema(schema, {
    target: 'openapi-3.0',
    // Describes what a caller sends, before values are cleaned up.
    io: 'input',
  }) as ApiResponseSchemaHost['schema'];
}
