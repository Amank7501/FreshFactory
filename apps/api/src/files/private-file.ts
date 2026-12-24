import { randomUUID } from 'node:crypto';
import { BadRequestException, StreamableFile } from '@nestjs/common';
import { cleanImage } from './clean-image.js';

/** Larger than a product photo, so small print stays readable. */
const MAX_SIDE = 2400;
const PDF_START = '%PDF-';

/**
 * Checks an uploaded document or report. The prefix makes its name differ from product photos, so the
 * public photo route refuses it.
 */
export async function preparePrivateFile(file: Buffer, prefix: string) {
  const isPdf = file.subarray(0, PDF_START.length).toString('latin1') === PDF_START;
  const content = isPdf ? file : await toImage(file);
  return { isPdf, content, fileKey: `${prefix}-${randomUUID()}.${isPdf ? 'pdf' : 'webp'}` };
}

/** A PDF can hold scripts and cannot be cleaned, so the browser saves it instead of opening it. */
export const sendPrivateFile = (content: Buffer, isPdf: boolean) =>
  isPdf
    ? new StreamableFile(content, {
        type: 'application/pdf',
        disposition: 'attachment; filename="document.pdf"',
      })
    : new StreamableFile(content, { type: 'image/webp' });

async function toImage(file: Buffer): Promise<Buffer> {
  try {
    return (await cleanImage(file, MAX_SIDE)).content;
  } catch {
    throw new BadRequestException('Use a PDF, or a JPG, PNG or WebP photo that opens normally.');
  }
}
