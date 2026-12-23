import { Controller, Get, Inject, Query } from '@nestjs/common';
import { ApiOkResponse, ApiTags } from '@nestjs/swagger';
import {
  dashboardSchema,
  salesRangeSchema,
  salesSchema,
  type SalesRange,
} from '@freshfactory/contracts';
import { StaffOnly } from '../auth/access.js';
import { toOpenApi } from '../common/to-open-api.js';
import { ZodValidationPipe } from '../common/zod-validation.pipe.js';
import { DashboardService } from './dashboard.service.js';

@ApiTags('Dashboard')
@Controller('admin')
export class DashboardController {
  constructor(@Inject(DashboardService) private readonly dashboard: DashboardService) {}

  @Get('dashboard')
  @StaffOnly({ permission: 'orders.view' })
  @ApiOkResponse({ schema: toOpenApi(dashboardSchema) })
  overview() {
    return this.dashboard.overview();
  }

  @Get('sales')
  @StaffOnly({ permission: 'sales.view' })
  @ApiOkResponse({ schema: toOpenApi(salesSchema) })
  sales(@Query(new ZodValidationPipe(salesRangeSchema)) range: SalesRange) {
    return this.dashboard.sales(range);
  }
}
