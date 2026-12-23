import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Header,
  Inject,
  Param,
  Post,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBody, ApiConsumes, ApiCreatedResponse, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import {
  createTicketSchema,
  listOf,
  orderLinkSchema,
  ticketMessageInputSchema,
  ticketSchema,
  ticketSummarySchema,
  type CreateTicket,
  type TicketMessageInput,
} from '@freshfactory/contracts';
import { CustomerOnly, FromCustomer, type CurrentCustomer } from '../auth/access.js';
import { toOpenApi } from '../common/to-open-api.js';
import { ZodValidationPipe } from '../common/zod-validation.pipe.js';
import { MAX_UPLOAD_BYTES } from '../files/clean-image.js';
import { TicketPhotosService } from './ticket-photos.service.js';
import { TicketsService } from './tickets.service.js';

@ApiTags('Support')
@CustomerOnly()
@Controller('tickets')
export class TicketsController {
  constructor(
    @Inject(TicketsService) private readonly tickets: TicketsService,
    @Inject(TicketPhotosService) private readonly photos: TicketPhotosService,
  ) {}

  @Get()
  @ApiOkResponse({ schema: toOpenApi(listOf(ticketSummarySchema)) })
  list(@FromCustomer() customer: CurrentCustomer) {
    return this.tickets.list(customer.id);
  }

  @Post()
  @ApiBody({ schema: toOpenApi(createTicketSchema) })
  @ApiCreatedResponse({ schema: toOpenApi(orderLinkSchema) })
  create(
    @FromCustomer() customer: CurrentCustomer,
    @Body(new ZodValidationPipe(createTicketSchema)) body: CreateTicket,
  ) {
    return this.tickets.create(customer.id, body);
  }

  @Get(':id')
  @ApiOkResponse({ schema: toOpenApi(ticketSchema) })
  get(@FromCustomer() customer: CurrentCustomer, @Param('id') id: string) {
    return this.tickets.get(customer.id, id);
  }

  @Post(':id/messages')
  @ApiBody({ schema: toOpenApi(ticketMessageInputSchema) })
  reply(
    @FromCustomer() customer: CurrentCustomer,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(ticketMessageInputSchema)) body: TicketMessageInput,
  ) {
    return this.tickets.reply(customer.id, id, body.text);
  }

  @Post(':id/photos')
  @ApiConsumes('multipart/form-data')
  @UseInterceptors(
    FileInterceptor('file', { limits: { fileSize: MAX_UPLOAD_BYTES, files: 1, fields: 0 } }),
  )
  addPhoto(
    @FromCustomer() customer: CurrentCustomer,
    @Param('id') id: string,
    @UploadedFile() file: Express.Multer.File | undefined,
  ) {
    if (!file) throw new BadRequestException('Choose a photo.');
    return this.tickets.addPhoto(customer.id, id, file.buffer);
  }

  @Get(':id/photos/:photoId')
  @Header('cache-control', 'private, no-store')
  @Header('x-content-type-options', 'nosniff')
  @ApiOkResponse({ content: { 'image/webp': {} } })
  photo(
    @FromCustomer() customer: CurrentCustomer,
    @Param('id') ticketId: string,
    @Param('photoId') id: string,
  ) {
    return this.photos.read({ id, ticketId, ticket: { customerId: customer.id } });
  }
}
