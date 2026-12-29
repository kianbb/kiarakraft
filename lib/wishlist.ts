import type { Prisma, PrismaClient } from '@prisma/client';
import {
  listingTitleTranslations,
  recordedTitle,
  translatedTitle,
} from './listing-title';
import { publicProductWhere } from './public-product';

export const wishlistSnapshotSelect = {
  title: true,
  translations: listingTitleTranslations,
  images: {
    orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }],
    take: 1,
    select: { url: true, alt: true },
  },
} satisfies Prisma.ProductSelect;

export async function readWishlist(
  db: Pick<PrismaClient, '$transaction'>,
  userId: string,
  locale = 'fa'
) {
  const { rows, products } = await db.$transaction(
    async tx => {
      const rows = await tx.wishlistItem.findMany({
        where: { userId },
        select: {
          id: true,
          userId: true,
          productId: true,
          createdAt: true,
          snapshotTitle: true,
          snapshotTitleEn: true,
          snapshotImageUrl: true,
        },
        orderBy: { createdAt: 'desc' },
      });
      const products = await tx.product.findMany({
        where: {
          ...publicProductWhere,
          id: { in: rows.map(row => row.productId) },
        },
        select: {
          ...wishlistSnapshotSelect,
          id: true,
          slug: true,
          description: true,
          priceToman: true,
          stock: true,
          seller: {
            select: {
              handle: true,
              displayName: true,
              shopName: true,
              verified: true,
            },
          },
        },
      });
      return { rows, products };
    },
    // Prisma can load the images and translations in separate statements.
    { isolationLevel: 'RepeatableRead' }
  );

  const byId = new Map(products.map(product => [product.id, product]));
  return rows.map(
    ({ snapshotTitle, snapshotTitleEn, snapshotImageUrl, ...item }) => {
      const product = byId.get(item.productId);
      if (!product) {
        return {
          ...item,
          unavailable: true,
          title: recordedTitle({ snapshotTitle, snapshotTitleEn }, locale),
          imageUrl: snapshotImageUrl,
        } as const;
      }
      const { translations: _translations, ...listing } = product;
      return {
        ...item,
        unavailable: false,
        product: {
          ...listing,
          title: translatedTitle(product, locale) ?? product.title,
        },
      } as const;
    }
  );
}
