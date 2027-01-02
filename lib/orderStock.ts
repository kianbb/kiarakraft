import type { Prisma, Product } from '@prisma/client';
import {
  listingTitleTranslations,
  snapshotListingTitle,
} from './listing-title';
import { isPublicProduct } from './public-product';
import { settlementProductWhere } from './product-moderation';

// A gallery edit must wait for the buyer's snapshot write to finish.
export async function lockListingSnapshot(
  tx: Prisma.TransactionClient,
  productId: string
) {
  const [product] = await tx.$queryRaw<
    (Pick<Product, 'stock' | 'title'> & Parameters<typeof isPublicProduct>[0])[]
  >`
    SELECT p.stock, p.active, p."isTest", p."eligibilityStatus", p.title,
           json_build_object('verified', s.verified) AS seller
    FROM "Product" p JOIN "SellerProfile" s ON s.id=p."sellerId"
    WHERE p.id = ${productId}
    FOR SHARE
  `;
  if (!product || !isPublicProduct(product)) return null;
  // Read the image after the lock, in case the gallery changed while waiting.
  const cover = await tx.listingImage.findFirst({
    where: { productId },
    orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }],
    select: { url: true },
  });
  const translations = await tx.productTranslation.findMany({
    ...listingTitleTranslations,
    where: { ...listingTitleTranslations.where, productId },
  });
  return {
    stock: product.stock,
    ...snapshotListingTitle({ ...product, translations }),
    snapshotImageUrl: cover?.url ?? null,
  };
}

type StockTransaction = {
  product: {
    updateMany(args: {
      where: Prisma.ProductWhereInput;
      data: Prisma.ProductUpdateManyMutationInput;
    }): Promise<{ count: number }>;
  };
};

export class OrderedStockUnavailable extends Error {}

// Run inside the payment transaction so any unavailable item rolls back the
// entire capture. The quantity guard and decrement must be a single write.
export async function decrementOrderedStock(
  tx: StockTransaction,
  items: { productId: string; quantity: number }[]
) {
  for (const item of items) {
    const updated = await tx.product.updateMany({
      where: {
        ...settlementProductWhere,
        id: item.productId,
        stock: { gte: item.quantity },
      },
      data: { stock: { decrement: item.quantity } },
    });
    if (updated.count !== 1) {
      throw new OrderedStockUnavailable(
        'Product unavailable or insufficient stock while finalizing order'
      );
    }
  }
}
