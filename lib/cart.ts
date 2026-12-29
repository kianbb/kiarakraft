import type { Prisma } from '@prisma/client';
import { availableForCheckout } from './product-moderation';

export const cartItemSelect = {
  id: true,
  productId: true,
  quantity: true,
  snapshotTitle: true,
  snapshotImageUrl: true,
  product: {
    select: {
      active: true,
      isTest: true,
      eligibilityStatus: true,
      title: true,
      slug: true,
      priceToman: true,
      stock: true,
      seller: { select: { id: true, displayName: true } },
      images: {
        orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }],
        take: 1,
        select: { url: true, alt: true },
      },
    },
  },
} satisfies Prisma.CartItemSelect;

type CartRow = Prisma.CartItemGetPayload<{ select: typeof cartItemSelect }>;

export function cartLine({
  id,
  quantity,
  productId,
  product,
  snapshotTitle,
  snapshotImageUrl,
}: CartRow) {
  if (!availableForCheckout(product)) {
    // Never substitute live listing fields, even for pre-migration carts.
    return {
      id,
      quantity,
      unavailable: true,
      title: snapshotTitle,
      imageUrl: snapshotImageUrl,
    } as const;
  }
  const { title, slug, priceToman, stock, seller, images } = product;
  return {
    id,
    quantity,
    productId,
    unavailable: false,
    product: { title, slug, priceToman, stock, seller, images },
  } as const;
}

export type CartLine = ReturnType<typeof cartLine>;
