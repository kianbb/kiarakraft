import { createHash } from 'node:crypto';
import type { PhotoAdjustment } from './photo-adjustment';

export const PRODUCT_PHOTO_PREFIX = 'kiarakraft/photos/';

export function productPhotoOwnerPrefix(userId: string): string {
  const owner = createHash('sha256').update(userId).digest('hex').slice(0, 16);
  return `${PRODUCT_PHOTO_PREFIX}${owner}/`;
}

// Draft listings have no row for savedUpload. Bind the retry key to both
// the original and the validated recipe, under the uploader's own prefix.
export function draftPhotoId(
  uploadId: string,
  original: Buffer,
  adjustment?: PhotoAdjustment
) {
  return (
    'draft-' +
    createHash('sha256')
      .update(JSON.stringify([uploadId, adjustment]))
      .update(original)
      .digest('hex')
  );
}
