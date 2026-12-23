import type { ProductImage } from '@freshfactory/contracts';

export const toImage = (row: {
  id: string;
  fileKey: string;
  alt: string;
  width: number;
  height: number;
}): ProductImage => ({
  id: row.id,
  url: `/api/v1/media/${row.fileKey}`,
  alt: row.alt,
  width: row.width,
  height: row.height,
});
