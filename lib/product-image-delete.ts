import type { PrismaClient } from '@prisma/client';
import {
  deleteImageFromCloudinary,
  extractPublicIdFromUrl,
} from './cloudinary';
import { withImageRevision } from './jobs/product-enqueue';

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
        (publicId && extractPublicIdFromUrl(candidate.url) === publicId)
    );
    return !referenced && (await deleteImageFromCloudinary(url));
  } catch {
    console.warn('Could not check or clean up a removed gallery asset');
    return false;
  }
}
