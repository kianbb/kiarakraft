import type { PrismaClient } from '@prisma/client';
import {
  deleteImageFromCloudinary,
  extractPublicIdFromUrl,
} from './cloudinary';
import { withImageRevision } from './jobs/product-enqueue';
import { log } from './log';
import {
  PRODUCT_PHOTO_PREFIX,
  productPhotoOwnerPrefix,
} from './product-image-id';

export class LastPhotoError extends Error {}

export async function removeListingImage(
  db: Pick<PrismaClient, '$transaction' | '$queryRaw'>,
  productId: string,
  imageId: string,
  { sellerId, userId }: { sellerId: string; userId: string }
) {
  const { url } = await withImageRevision(db, productId, sellerId, async tx => {
    // Concurrent removals must count after acquiring the product lock.
    if ((await tx.listingImage.count({ where: { productId } })) <= 1)
      throw new LastPhotoError();
    return tx.listingImage.delete({
      where: { id: imageId, productId },
      select: { url: true },
    });
  });

  try {
    // Check after the gallery removal commits. Snapshot writers that read
    // this cover hold a product lock, so they finish before the removal.
    // One statement also sees a consistent view of cart-to-order moves.
    const publicId = extractPublicIdFromUrl(url);
    if (!publicId) return false;
    // A listing URL can point to another account's photo.
    const hasPairedId = publicId.startsWith(PRODUCT_PHOTO_PREFIX);
    if (hasPairedId && !publicId.startsWith(productPhotoOwnerPrefix(userId)))
      return false;
    const candidates = await db.$queryRaw<{ url: string }[]>`
      SELECT DISTINCT url FROM (
        SELECT "snapshotImageUrl" AS url FROM "WishlistItem"
        UNION ALL
        SELECT "snapshotImageUrl" FROM "CartItem"
        UNION ALL
        SELECT "snapshotImageUrl" FROM "OrderItem"
        UNION ALL
        SELECT url FROM "ListingImage"
      ) AS image_urls
      WHERE url = ${url} OR strpos(url, ${publicId}::text) > 0
    `;
    const referenced = candidates.some(
      candidate =>
        candidate.url === url ||
        extractPublicIdFromUrl(candidate.url) === publicId
    );
    if (referenced) return false;
    if (await deleteImageFromCloudinary(publicId)) {
      if (
        !hasPairedId ||
        (await deleteImageFromCloudinary(publicId, 'authenticated'))
      )
        return true;
    }
  } catch {
    // The listing change already committed.
  }
  log.warn('product_image_delete_cleanup_failed');
  return false;
}
