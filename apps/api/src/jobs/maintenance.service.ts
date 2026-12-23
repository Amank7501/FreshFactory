import { Inject, Injectable, Logger } from '@nestjs/common';
import { NotificationsService } from '../notifications/notifications.service.js';
import { PaymentsService } from '../payments/payments.service.js';

/** Everything that must happen even when nobody has the app open. */
@Injectable()
export class MaintenanceService {
  private readonly logger = new Logger(MaintenanceService.name);

  constructor(
    @Inject(PaymentsService) private readonly payments: PaymentsService,
    @Inject(NotificationsService) private readonly notifications: NotificationsService,
  ) {}

  async run(): Promise<void> {
    await this.each(
      await this.payments.duePayments(),
      (id) => this.payments.settle(id),
      (id) => this.payments.postponeCheck(id),
    );
    await this.each(await this.payments.overdueOrders(), (id) => this.payments.expire(id));
    await this.each(await this.payments.dueRefunds(), (id) => this.payments.processRefund(id));
    await this.each(await this.notifications.dueEmails(), (id) => this.notifications.email(id));
  }

  /** One failure must not stop the rest. */
  private async each(
    ids: string[],
    work: (id: string) => Promise<void>,
    onFailure?: (id: string) => Promise<void>,
  ): Promise<void> {
    for (const id of ids) {
      try {
        await work(id);
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        this.logger.error(`Background work failed for ${id}: ${message}`);
        await onFailure?.(id).catch(() => undefined);
      }
    }
  }
}
