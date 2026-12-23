import { Inject, Injectable, Logger, type OnApplicationShutdown } from '@nestjs/common';
import { PgBoss } from 'pg-boss';
import { ENV, type Env } from '../config/env.js';

const QUEUE = 'order-maintenance';
const RETRY_START_MS = 15_000;

/**
 * Runs the maintenance work every minute, and sooner after a change. What needs doing is always
 * read from our own tables, so a lost or repeated job does no harm.
 */
@Injectable()
export class JobsService implements OnApplicationShutdown {
  private readonly logger = new Logger(JobsService.name);
  private boss: PgBoss | null = null;
  private retry: NodeJS.Timeout | undefined;
  private isStopping = false;

  constructor(@Inject(ENV) private readonly env: Env) {}

  /** Keeps trying in the background, so the API can start while the database is down. */
  async start(work: () => Promise<void>): Promise<void> {
    const boss = new PgBoss({
      connectionString: this.env.DATABASE_URL,
      max: 3,
      connectionTimeoutMillis: 5000,
    });
    boss.on('error', (error) => this.logger.error(`Background jobs: ${error.message}`));
    try {
      await boss.start();
      // At most one waiting and one running job, however often work is requested.
      await boss.createQueue(QUEUE, { policy: 'stately', retryLimit: 0 });
      await boss.work(QUEUE, { pollingIntervalSeconds: 1 }, work);
      await boss.schedule(QUEUE, '* * * * *');
      this.boss = boss;
      this.logger.log('Background jobs started');
      if (this.isStopping) await this.onApplicationShutdown();
    } catch (error) {
      this.logger.error(`Background jobs could not start: ${String(error)}`);
      await boss.stop({ graceful: false }).catch(() => undefined);
      if (!this.isStopping) {
        this.retry = setTimeout(() => void this.start(work), RETRY_START_MS).unref();
      }
    }
  }

  /** Asks for the work to run now. If this fails, the next minute picks it up. */
  wake(): void {
    this.boss?.send(QUEUE).catch(() => undefined);
  }

  async onApplicationShutdown(): Promise<void> {
    this.isStopping = true;
    clearTimeout(this.retry);
    const { boss } = this;
    this.boss = null;
    await boss?.stop({ graceful: true, timeout: 5000 }).catch(() => undefined);
  }
}
