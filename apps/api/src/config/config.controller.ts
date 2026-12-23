import { Controller, Get, Inject } from '@nestjs/common';
import { ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { publicConfigSchema, type PublicConfig } from '@freshfactory/contracts';
import { Public } from '../auth/access.js';
import { toOpenApi } from '../common/to-open-api.js';
import { TERMS_VERSION } from '../customers/customers.service.js';
import { ENV, type Env } from './env.js';

@ApiTags('Config')
@Public()
@Controller('config')
export class ConfigController {
  constructor(@Inject(ENV) private readonly env: Env) {}

  @Get()
  @ApiOkResponse({ schema: toOpenApi(publicConfigSchema) })
  get(): PublicConfig {
    return {
      googleLogin: Boolean(this.env.GOOGLE_CLIENT_ID),
      ordering: this.env.PAYMENT_PROVIDER !== 'none',
      termsVersion: TERMS_VERSION,
    };
  }
}
