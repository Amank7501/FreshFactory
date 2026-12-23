import { z } from 'zod';

export const livenessSchema = z.object({ status: z.literal('ok') });
export type Liveness = z.infer<typeof livenessSchema>;

export const readinessSchema = z.object({
  status: z.literal('ok'),
  database: z.literal('ok'),
});
export type Readiness = z.infer<typeof readinessSchema>;
