import { Controller, Get, Inject, Query } from '@nestjs/common';
import { ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { auditEventSchema, listOf } from '@freshfactory/contracts';
import { z } from 'zod';
import { StaffOnly } from '../auth/access.js';
import { toOpenApi } from '../common/to-open-api.js';
import { ZodValidationPipe } from '../common/zod-validation.pipe.js';
import { AuditService } from './audit.service.js';

const querySchema = z.object({
  cursor: z
    .string()
    .regex(/^\d{1,18}$/)
    .transform((value) => BigInt(value))
    .optional(),
});

@ApiTags('Audit')
@Controller('audit-events')
export class AuditController {
  constructor(@Inject(AuditService) private readonly audit: AuditService) {}

  @Get()
  @StaffOnly({ permission: 'audit.view' })
  @ApiOkResponse({ schema: toOpenApi(listOf(auditEventSchema)) })
  list(@Query(new ZodValidationPipe(querySchema)) query: z.infer<typeof querySchema>) {
    return this.audit.list(query.cursor);
  }
}
