import { Controller, Get, Inject, Logger, ServiceUnavailableException } from '@nestjs/common';
import { ApiOkResponse, ApiServiceUnavailableResponse, ApiTags } from '@nestjs/swagger';
import {
  errorResponseSchema,
  livenessSchema,
  readinessSchema,
  type Liveness,
  type Readiness,
} from '@freshfactory/contracts';
import { Public } from '../auth/access.js';
import { toOpenApi } from '../common/to-open-api.js';
import { PrismaService } from '../database/prisma.service.js';

@ApiTags('Health')
@Public()
@Controller('health')
export class HealthController {
  private readonly logger = new Logger(HealthController.name);

  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  @Get('live')
  @ApiOkResponse({ schema: toOpenApi(livenessSchema) })
  live(): Liveness {
    return { status: 'ok' };
  }

  @Get('ready')
  @ApiOkResponse({ schema: toOpenApi(readinessSchema) })
  @ApiServiceUnavailableResponse({ schema: toOpenApi(errorResponseSchema) })
  async ready(): Promise<Readiness> {
    try {
      await this.prisma.$queryRaw`SELECT 1`;
    } catch (error) {
      this.logger.error('Database check failed', error instanceof Error ? error.stack : undefined);
      throw new ServiceUnavailableException('The database is not reachable.');
    }
    return { status: 'ok', database: 'ok' };
  }
}
