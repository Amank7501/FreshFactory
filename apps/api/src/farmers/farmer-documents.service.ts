import {
  ConflictException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  type StreamableFile,
} from '@nestjs/common';
import type { DocumentInput, FarmerDocument } from '@freshfactory/contracts';
import { AuditService, type Transaction } from '../audit/audit.service.js';
import { Clock } from '../common/clock.js';
import { fromDateColumn, toDateColumn } from '../common/dates.js';
import { PrismaService } from '../database/prisma.service.js';
import { FILE_STORAGE, type FileStorage } from '../files/file-storage.js';
import { preparePrivateFile, sendPrivateFile } from '../files/private-file.js';
import type { Prisma } from '../generated/prisma/client.js';
import type { Actor } from '../staff/staff.service.js';
import { lockFarmer } from './lock-farmer.js';

const MAX_DOCUMENTS = 30;

export const documentInclude = {
  checkedBy: { select: { name: true } },
} satisfies Prisma.FarmerDocumentInclude;
type DocumentRow = Prisma.FarmerDocumentGetPayload<{ include: typeof documentInclude }>;

export const toDocument = (row: DocumentRow): FarmerDocument => ({
  id: row.id,
  type: row.type,
  label: row.label,
  isPdf: row.isPdf,
  expiresOn: row.expiresOn && fromDateColumn(row.expiresOn),
  checkedBy: row.checkedBy?.name ?? null,
  uploadedAt: row.uploadedAt.toISOString(),
});

/** Agreements, licences and reports. They hold personal details, so every read needs permission. */
@Injectable()
export class FarmerDocumentsService {
  private readonly logger = new Logger(FarmerDocumentsService.name);

  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(FILE_STORAGE) private readonly storage: FileStorage,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(Clock) private readonly clock: Clock,
  ) {}

  async add(
    actor: Actor & { id: string },
    farmerId: string,
    file: Buffer,
    { type, label, expiresOn }: DocumentInput,
  ): Promise<void> {
    const { isPdf, content, fileKey } = await preparePrivateFile(file, 'farmer');
    await this.storage.save(fileKey, content);
    try {
      await this.prisma.$transaction(async (tx) => {
        await lockFarmer(tx, farmerId);
        if ((await tx.farmerDocument.count({ where: { farmerId } })) >= MAX_DOCUMENTS) {
          throw new ConflictException(`A farmer can have ${MAX_DOCUMENTS} documents.`);
        }
        await tx.farmerDocument.create({
          data: {
            farmerId,
            type,
            label,
            fileKey,
            isPdf,
            expiresOn: expiresOn && toDateColumn(expiresOn),
            uploadedById: actor.id,
            uploadedAt: this.clock.now(),
          },
        });
        await this.record(tx, actor, farmerId, 'farmer.document_added', type);
      });
    } catch (error) {
      await this.removeFile(fileKey);
      throw error;
    }
  }

  async read(farmerId: string, id: string): Promise<StreamableFile> {
    const row = await this.prisma.farmerDocument.findFirst({ where: { id, farmerId } });
    const content = row && (await this.storage.read(row.fileKey));
    if (!content) throw new NotFoundException('Document not found.');
    return sendPrivateFile(content, row.isPdf);
  }

  async setChecked(
    actor: Actor & { id: string },
    farmerId: string,
    id: string,
    checked: boolean,
  ): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const row = await this.find(tx, farmerId, id);
      if ((row.checkedById !== null) === checked) return;
      await tx.farmerDocument.update({
        where: { id },
        data: { checkedById: checked ? actor.id : null },
      });
      const action = checked ? 'farmer.document_checked' : 'farmer.document_unchecked';
      await this.record(tx, actor, farmerId, action, row.type);
    });
  }

  async remove(actor: Actor, farmerId: string, id: string): Promise<void> {
    const fileKey = await this.prisma.$transaction(async (tx) => {
      const row = await this.find(tx, farmerId, id);
      await tx.farmerDocument.delete({ where: { id } });
      await this.record(tx, actor, farmerId, 'farmer.document_removed', row.type);
      return row.fileKey;
    });
    await this.removeFile(fileKey);
  }

  private async find(tx: Transaction, farmerId: string, id: string) {
    await lockFarmer(tx, farmerId);
    const row = await tx.farmerDocument.findFirst({ where: { id, farmerId } });
    if (!row) throw new NotFoundException('Document not found.');
    return row;
  }

  private async removeFile(fileKey: string): Promise<void> {
    await this.storage.remove(fileKey).catch(() => {
      this.logger.error(`Could not delete the file ${fileKey}`);
    });
  }

  private record(tx: Transaction, actor: Actor, farmerId: string, action: string, type: string) {
    return this.audit.record(tx, {
      actorId: actor.id,
      requestId: actor.requestId,
      action,
      entityType: 'farmer',
      entityId: farmerId,
      after: { type },
    });
  }
}
