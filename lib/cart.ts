import type { Prisma } from '@prisma/client';
import {
  listingTitleTranslations,
  recordedTitle,
  translatedTitle,
} from './listing-title';
import { availableForCheckout } from './product-moderation';

export const cartItemSelect = {
  id: true,
  productId: true,
  quantity: true,
  snapshotTitle: true,
  snapshotTitleEn: true,
  snapshotImageUrl: true,
  product: {
    select: {
      active: true,
      isTest: true,
      eligibilityStatus: true,
      title: true,
      translations: listingTitleTranslations,
      slug: true,
      priceToman: true,
      stock: true,
      seller: { select: { id: true, displayName: true, verified: true } },
      images: {
        orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }],
        take: 1,
        select: { url: true, alt: true },
      },
    },
  },
} satisfies Prisma.CartItemSelect;

type CartRow = Prisma.CartItemGetPayload<{ select: typeof cartItemSelect }>;

export function cartLine(row: CartRow, locale = 'fa') {
  const { id, quantity, productId, product, snapshotImageUrl } = row;
  const savedTitle = recordedTitle(row, locale);
  if (!product.seller.verified || !availableForCheckout(product)) {
    // Never substitute live listing fields, even for pre-migration carts.
    return {
      id,
      quantity,
      unavailable: true,
      title: savedTitle,
      imageUrl: snapshotImageUrl,
    } as const;
  }
  const title = translatedTitle(product, locale) ?? savedTitle ?? product.title;
  const { slug, priceToman, stock, images } = product;
  const seller = {
    id: product.seller.id,
    displayName: product.seller.displayName,
  };
  return {
    id,
    quantity,
    productId,
    unavailable: false,
    product: { title, slug, priceToman, stock, seller, images },
  } as const;
}

export type CartLine = ReturnType<typeof cartLine>;
