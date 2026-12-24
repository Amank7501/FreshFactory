import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from 'node:crypto';

const ALGORITHM = 'aes-256-gcm';
const IV_BYTES = 12;
const TAG_BYTES = 16;
const VERSION = 'v1.';

const keyFrom = (secret: string) =>
  Buffer.from(hkdfSync('sha256', secret, '', 'farmer-payment-details', 32));

/** The owner's ID is sealed in, so a value copied to another row cannot be read there. */
export function encrypt(secret: string, ownerId: string, text: string): string {
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv(ALGORITHM, keyFrom(secret), iv).setAAD(Buffer.from(ownerId));
  const content = Buffer.concat([cipher.update(text, 'utf8'), cipher.final()]);
  return VERSION + Buffer.concat([iv, cipher.getAuthTag(), content]).toString('base64');
}

/** Returns null when the secret is not the one used to encrypt, or the value was changed. */
export function decrypt(secret: string, ownerId: string, value: string): string | null {
  if (!value.startsWith(VERSION)) return null;
  const data = Buffer.from(value.slice(VERSION.length), 'base64');
  try {
    const decipher = createDecipheriv(ALGORITHM, keyFrom(secret), data.subarray(0, IV_BYTES), {
      authTagLength: TAG_BYTES,
    });
    decipher.setAAD(Buffer.from(ownerId));
    decipher.setAuthTag(data.subarray(IV_BYTES, IV_BYTES + TAG_BYTES));
    return Buffer.concat([
      decipher.update(data.subarray(IV_BYTES + TAG_BYTES)),
      decipher.final(),
    ]).toString('utf8');
  } catch {
    return null;
  }
}
