import type { Prisma, Product } from '@prisma/client';
import { canPurchase, settlementProductWhere } from './product-moderation';

// A gallery edit must wait until the cart write and product projection finish.
export async function lockCartProduct(
  tx: Prisma.TransactionClient,
  productId: string
) {
  const [product] = await tx.$queryRaw<
    Pick<
      Product,
      'stock' | 'active' | 'isTest' | 'eligibilityStatus' | 'title'
    >[]
  >`
    SELECT stock, active, "isTest", "eligibilityStatus", title
    FROM "Product" WHERE id = ${productId} FOR SHARE
  `;
  if (!product || !canPurchase(product)) return null;
  // Read the image after the lock, in case the gallery changed while waiting.
  const cover = await tx.listingImage.findFirst({
    where: { productId },
    orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }],
    select: { url: true },
  });
  return {
    stock: product.stock,
    snapshotTitle: product.title,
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
      throw new Error(
        'Product unavailable or insufficient stock while finalizing order'
      );
    }
  }
}
