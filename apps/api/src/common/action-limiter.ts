import { createHash } from 'node:crypto';
import type { PrismaService } from '../database/prisma.service.js';

/** Counts an action per subject in PostgreSQL. Returns false once the limit is passed. */
export async function allowAction(
  prisma: PrismaService,
  action: string,
  subject: string,
  limit: { max: number; windowSeconds: number },
): Promise<boolean> {
  const key = createHash('sha256').update(`${action}:${subject}`).digest('hex');
  const [row] = await prisma.$queryRaw<{ count: number }[]>`
    INSERT INTO action_limit AS l (key, count, window_started_at) VALUES (${key}, 1, now())
    ON CONFLICT (key) DO UPDATE SET
      count = CASE WHEN l.window_started_at < now() - make_interval(secs => ${limit.windowSeconds}::int)
        THEN 1 ELSE l.count + 1 END,
      window_started_at = CASE WHEN l.window_started_at < now() - make_interval(secs => ${limit.windowSeconds}::int)
        THEN now() ELSE l.window_started_at END
    RETURNING count`;
  const count = row?.count ?? 1;
  if (count === 1) {
    await prisma.$executeRaw`DELETE FROM action_limit WHERE window_started_at < now() - interval '1 day'`;
  }
  return count <= limit.max;
}
