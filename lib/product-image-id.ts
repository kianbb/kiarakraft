import { createHash } from 'node:crypto';

export const PRODUCT_PHOTO_PREFIX = 'kiarakraft/photos/';

export function productPhotoOwnerPrefix(userId: string): string {
  const owner = createHash('sha256').update(userId).digest('hex').slice(0, 16);
  return `${PRODUCT_PHOTO_PREFIX}${owner}/`;
}
