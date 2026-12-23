import { randomUUID } from 'node:crypto';
import { Inject, Injectable, NotFoundException, StreamableFile } from '@nestjs/common';
import { Clock } from '../common/clock.js';
import { PrismaService } from '../database/prisma.service.js';
import { cleanImage } from '../files/clean-image.js';
import { FILE_STORAGE, type FileStorage } from '../files/file-storage.js';
import type { Prisma } from '../generated/prisma/client.js';
import { SettingsService } from '../settings/settings.service.js';

const DAY_MS = 24 * 60 * 60_000;

/** Ticket photos may show people and homes, so they are private and are deleted after a while. */
@Injectable()
export class TicketPhotosService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(FILE_STORAGE) private readonly storage: FileStorage,
    @Inject(SettingsService) private readonly settings: SettingsService,
    @Inject(Clock) private readonly clock: Clock,
  ) {}

  /** The file name starts differently from product photos, so the public photo route refuses it. */
  async store(file: Buffer): Promise<{ fileKey: string; width: number; height: number }> {
    const { content, width, height } = await cleanImage(file);
    const fileKey = `ticket-${randomUUID()}.webp`;
    await this.storage.save(fileKey, content);
    return { fileKey, width, height };
  }

  discard(fileKey: string): Promise<void> {
    return this.storage.remove(fileKey).catch(() => undefined);
  }

  /** The caller says which ticket the person may see. */
  async read(where: Prisma.TicketPhotoWhereInput): Promise<StreamableFile> {
    const photo = await this.prisma.ticketPhoto.findFirst({ where });
    const content = photo && (await this.storage.read(photo.fileKey));
    if (!content) throw new NotFoundException('Photo not found.');
    return new StreamableFile(content, { type: 'image/webp' });
  }

  async expired(): Promise<string[]> {
    const { photoRetentionDays } = await this.settings.getSupport();
    const before = new Date(this.clock.now().getTime() - photoRetentionDays * DAY_MS);
    const rows = await this.prisma.ticketPhoto.findMany({
      where: { ticket: { status: 'SOLVED', solvedAt: { lt: before } } },
      take: 100,
      select: { id: true },
    });
    return rows.map((row) => row.id);
  }

  /** The file goes first. If that fails, the row stays and the next run tries again. */
  async remove(id: string): Promise<void> {
    const photo = await this.prisma.ticketPhoto.findUnique({ where: { id } });
    if (!photo) return;
    await this.storage.remove(photo.fileKey);
    await this.prisma.ticketPhoto.deleteMany({ where: { id } });
  }
}
