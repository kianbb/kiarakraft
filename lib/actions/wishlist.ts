'use server';

import { auth } from '@/lib/auth';
import { redirect } from 'next/navigation';
import { prisma } from '@/lib/db';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { publicProductWhere } from '@/lib/public-product';
import { snapshotListingTitle } from '@/lib/listing-title';
import { readWishlist, wishlistSnapshotSelect } from '@/lib/wishlist';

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
        const product = await tx.product.findUnique({
          where: { id: productId, ...publicProductWhere },
          select: wishlistSnapshotSelect,
        });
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
        await tx.wishlistItem.create({
          data: {
            ...key,
            ...snapshotListingTitle(product),
            snapshotImageUrl: product.images[0]?.url ?? null,
          },
        });
        return { success: true, isInWishlist: true };
      },
      { isolationLevel: 'RepeatableRead' }
    );
    if (!result.success) return result;

    // Revalidate pages that might show wishlist state
    revalidatePath('/');
    revalidatePath('/explore');
    revalidatePath('/[locale]/(public)/product/[slug]', 'page');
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
  const session = await auth();
  if (!session?.user?.id) {
    redirect('/auth/login');
  }

  try {
    return await readWishlist(prisma, session.user.id, locale);
  } catch (error) {
    console.error('Error fetching wishlist:', error);
    return [];
  }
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
