import { Controller, Get, Inject, Param } from '@nestjs/common';
import { ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { listOf, publicProductSchema } from '@freshfactory/contracts';
import { Public } from '../auth/access.js';
import { toOpenApi } from '../common/to-open-api.js';
import { CatalogueService } from './catalogue.service.js';

@ApiTags('Catalogue')
@Public()
@Controller('catalogue/products')
export class CatalogueController {
  constructor(@Inject(CatalogueService) private readonly catalogue: CatalogueService) {}

  @Get()
  @ApiOkResponse({ schema: toOpenApi(listOf(publicProductSchema)) })
  list() {
    return this.catalogue.list();
  }

  @Get(':slug')
  @ApiOkResponse({ schema: toOpenApi(publicProductSchema) })
  get(@Param('slug') slug: string) {
    return this.catalogue.get(slug);
  }
}
