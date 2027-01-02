'use server';

import { auth } from '@/lib/auth';
import { redirect } from 'next/navigation';
import { prisma } from '@/lib/db';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { lockListingSnapshot } from '@/lib/orderStock';
import { readWishlist } from '@/lib/wishlist';

const toggleWishlistSchema = z.object({
  productId: z.string().min(1, 'Product ID is required'),
});

export interface WishlistActionResult {
  success: boolean;
  isInWishlist?: boolean;
  error?: string;
}

/**
 * Toggle a product in/out of the user's wishlist
 */
export async function toggleWishlistAction(
  productId: string
): Promise<WishlistActionResult> {
  try {
    // Validate input
    const validatedFields = toggleWishlistSchema.safeParse({ productId });
    if (!validatedFields.success) {
      return {
        success: false,
        error: 'Invalid product ID',
      };
    }

    // Check authentication
    const session = await auth();
    if (!session?.user?.id) {
      return {
        success: false,
        error: 'Authentication required',
      };
    }

    const userId = session.user.id;

    const result = await prisma.$transaction(
      async (tx): Promise<WishlistActionResult> => {
        const key = { userId, productId };
        const existing = await tx.wishlistItem.findUnique({
          where: { userId_productId: key },
          select: { id: true },
        });
        if (existing) {
          await tx.wishlistItem.delete({ where: { id: existing.id } });
          return { success: true, isInWishlist: false };
        }
        const product = await lockListingSnapshot(tx, productId);
        if (!product) {
          return {
            success: false,
            error: 'Product not found or not available',
          };
        }
        const count = await tx.wishlistItem.count({ where: { userId } });
        const MAX_WISHLIST_ITEMS = 100;
        if (count >= MAX_WISHLIST_ITEMS) {
          return {
            success: false,
            error: `Maximum of ${MAX_WISHLIST_ITEMS} wishlist items allowed`,
          };
        }
        const { snapshotTitle, snapshotTitleEn, snapshotImageUrl } = product;
        await tx.wishlistItem.create({
          data: { ...key, snapshotTitle, snapshotTitleEn, snapshotImageUrl },
        });
        return { success: true, isInWishlist: true };
      }
    );
    if (!result.success) return result;

    revalidatePath('/[locale]/account/wishlist', 'page');

    return result;
  } catch (error) {
    console.error('Error toggling wishlist:', error);
    return {
      success: false,
      error: 'Failed to update wishlist. Please try again.',
    };
  }
}

/**
 * Get user's wishlist items
 */
export async function getUserWishlist(locale = 'fa') {
  const userId = (await auth())?.user?.id;
  const language = locale === 'en' ? 'en' : 'fa';
  if (!userId) {
    const callback = new URLSearchParams({
      callbackUrl: `/${language}/account/wishlist`,
    });
    redirect(`/${language}/auth/login?${callback}`);
  }
  const items = await readWishlist(prisma, userId, language).catch(() => null);
  return { userId, items };
}

/**
 * Check if a product is in the user's wishlist
 */
export async function isProductInWishlist(productId: string): Promise<boolean> {
  const session = await auth();
  if (!session?.user?.id) {
    return false;
  }

  try {
    const wishlistItem = await prisma.wishlistItem.findUnique({
      where: {
        userId_productId: {
          userId: session.user.id,
          productId,
        },
      },
    });

    return !!wishlistItem;
  } catch (error) {
    console.error('Error checking wishlist status:', error);
    return false;
  }
}

/**
 * Remove multiple items from wishlist
 */
export async function removeFromWishlistAction(
  productIds: string[]
): Promise<WishlistActionResult> {
  try {
    const session = await auth();
    if (!session?.user?.id) {
      return {
        success: false,
        error: 'Authentication required',
      };
    }

    await prisma.wishlistItem.deleteMany({
      where: {
        userId: session.user.id,
        productId: { in: productIds },
      },
    });

    revalidatePath('/[locale]/account/wishlist', 'page');

    return { success: true };
  } catch (error) {
    console.error('Error removing from wishlist:', error);
    return {
      success: false,
      error: 'Failed to remove items from wishlist.',
    };
  }
}
