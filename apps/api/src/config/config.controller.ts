import { Controller, Get, Inject } from '@nestjs/common';
import { ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { publicConfigSchema, type PublicConfig } from '@freshfactory/contracts';
import { Public } from '../auth/access.js';
import { toOpenApi } from '../common/to-open-api.js';
import { TERMS_VERSION } from '../customers/customers.service.js';
import { SettingsService } from '../settings/settings.service.js';
import { ENV, isPrepaidOpen, type Env } from './env.js';

@ApiTags('Config')
@Public()
@Controller('config')
export class ConfigController {
  constructor(
    @Inject(ENV) private readonly env: Env,
    @Inject(SettingsService) private readonly settings: SettingsService,
  ) {}

  @Get()
  @ApiOkResponse({ schema: toOpenApi(publicConfigSchema) })
  async get(): Promise<PublicConfig> {
    const { reportDays, maxPhotos, maxPhotoMb } = await this.settings.getSupport();
    const { minTopUpPaise, maxTopUpPaise, maxBalancePaise, maxPauseDays } =
      await this.settings.getSubscriptions();
    const { deliveryFeePaise } = await this.settings.getOrders();
    return {
      googleLogin: Boolean(this.env.GOOGLE_CLIENT_ID),
      ordering: this.env.PAYMENT_PROVIDER !== 'none',
      subscriptions: isPrepaidOpen(this.env)
        ? { minTopUpPaise, maxTopUpPaise, maxBalancePaise, maxPauseDays, deliveryFeePaise }
        : null,
      termsVersion: TERMS_VERSION,
      support: { reportDays, maxPhotos, maxPhotoMb },
    };
  }
}
