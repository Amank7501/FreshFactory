import {
  Controller,
  Get,
  Header,
  Inject,
  NotFoundException,
  Param,
  StreamableFile,
} from '@nestjs/common';
import { ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { Public } from '../auth/access.js';
import { FILE_STORAGE, type FileStorage } from './file-storage.js';

const KEY = /^[0-9a-f-]{36}\.webp$/;

@ApiTags('Media')
@Public()
@Controller('media')
export class MediaController {
  constructor(@Inject(FILE_STORAGE) private readonly storage: FileStorage) {}

  @Get(':key')
  @Header('cache-control', 'public, max-age=31536000, immutable')
  @Header('x-content-type-options', 'nosniff')
  @ApiOkResponse({ content: { 'image/webp': {} } })
  async get(@Param('key') key: string): Promise<StreamableFile> {
    const file = KEY.test(key) ? await this.storage.read(key) : null;
    if (!file) throw new NotFoundException('Image not found.');
    return new StreamableFile(file, { type: 'image/webp' });
  }
}
