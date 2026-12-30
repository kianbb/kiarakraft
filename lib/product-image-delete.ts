import type { PrismaClient } from '@prisma/client';
import {
  deleteImageFromCloudinary,
  extractPublicIdFromUrl,
  UPLOAD_FOLDER,
} from './cloudinary';
import { withImageRevision } from './jobs/product-enqueue';
import { log } from './log';

export async function removeListingImage(
  db: Pick<PrismaClient, '$transaction' | '$queryRaw'>,
  productId: string,
  sellerId: string,
  imageId: string
) {
  const { url } = await withImageRevision(db, productId, sellerId, tx =>
    tx.listingImage.delete({
      where: { id: imageId, productId },
      select: { url: true },
    })
  );

  try {
    // Check after the gallery removal commits. Snapshot writers that read
    // this cover hold a product lock, so they finish before the removal.
    // One statement also sees a consistent view of cart-to-order moves.
    const publicId = extractPublicIdFromUrl(url);
    if (!publicId) return false;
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
      // Only the publisher's IDs have a paired original. Sellers can also
      // attach other public URLs, whose IDs must never target private assets.
      const productPhotoId = publicId.slice(UPLOAD_FOLDER.length + 1);
      const hasPairedId =
        publicId.startsWith(`${UPLOAD_FOLDER}/`) &&
        /^(?:products\/[^/]+\/)?[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(
          productPhotoId
        );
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
