import { BadRequestException } from '@nestjs/common';
import sharp from 'sharp';

export const MAX_UPLOAD_BYTES = 8 * 1024 * 1024;
const MAX_PIXELS = 40_000_000;
const MAX_SIDE = 1200;

/** Rebuilds an image from its pixels, which drops hidden data such as location or attached code. */
export async function cleanImage(
  input: Buffer,
  maxSide = MAX_SIDE,
): Promise<{ content: Buffer; width: number; height: number }> {
  try {
    const image = sharp(input, { limitInputPixels: MAX_PIXELS, failOn: 'error' });
    const { format } = await image.metadata();
    if (!['jpeg', 'png', 'webp'].includes(format ?? '')) throw new Error('Unsupported format');
    const { data, info } = await image
      .rotate()
      .resize({ width: maxSide, height: maxSide, fit: 'inside', withoutEnlargement: true })
      .webp({ quality: 80 })
      .toBuffer({ resolveWithObject: true });
    return { content: data, width: info.width, height: info.height };
  } catch {
    throw new BadRequestException('Use a JPG, PNG or WebP photo that opens normally.');
  }
}
