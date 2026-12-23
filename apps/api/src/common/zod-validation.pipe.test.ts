import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { ValidationError, ZodValidationPipe } from './zod-validation.pipe.js';

const pipe = new ZodValidationPipe(z.object({ item: z.object({ quantity: z.number().min(1) }) }));

describe('ZodValidationPipe', () => {
  it('returns parsed data without unknown fields', () => {
    expect(pipe.transform({ item: { quantity: 2 }, isAdmin: true })).toEqual({
      item: { quantity: 2 },
    });
  });

  it('reports the path of each invalid field', () => {
    try {
      pipe.transform({ item: { quantity: 0 } });
      expect.unreachable();
    } catch (error) {
      expect(error).toBeInstanceOf(ValidationError);
      expect((error as ValidationError).details[0]?.path).toBe('item.quantity');
    }
  });
});
