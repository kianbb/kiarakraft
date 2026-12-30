'use server';

import { withImageRevision } from '@/lib/jobs/product-enqueue';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { UPLOAD_FOLDER } from '@/lib/cloudinary';
import { removeListingImage } from '@/lib/product-image-delete';
import { revalidateTag } from 'next/cache';
import { isStagingDeployment } from '@/lib/deployment-policy';
import { ProductImageInputError } from '@/lib/product-image-input';
import { publishProductImages } from '@/lib/product-image-publish';
import { log } from '@/lib/log';

export async function uploadProductImage(formData: FormData) {
  if (isStagingDeployment()) {
    return { success: false, error: 'Image uploads are disabled in staging' };
  }
  try {
    const session = await auth();

    if (!session?.user?.email) {
      return { success: false, error: 'Unauthorized' };
    }

    const user = await prisma.user.findUnique({
      where: { email: session.user.email },
      include: { sellerProfile: true },
    });

    if (!user || user.role !== 'SELLER' || !user.sellerProfile) {
      return { success: false, error: 'Seller profile required' };
    }
    const sellerId = user.sellerProfile.id;

    const files = formData.getAll('file');
    const productIds = formData.getAll('productId');
    const productId = productIds[0];
    if (
      files.length !== 1 ||
      productIds.length !== 1 ||
      typeof productId !== 'string' ||
      !productId
    ) {
      return { success: false, error: 'File and product ID are required' };
    }

    // Verify product ownership
    const product = await prisma.product.findFirst({
      where: {
        id: productId,
        sellerId,
      },
    });

    if (!product) {
      return { success: false, error: 'Product not found or access denied' };
    }

    const listingImage = await publishProductImages(
      files,
      ([image]) =>
        withImageRevision(prisma, productId, sellerId, async tx => {
          const maxSortOrder = await tx.listingImage.findFirst({
            where: { productId },
            orderBy: { sortOrder: 'desc' },
            select: { sortOrder: true },
          });
          return tx.listingImage.create({
            data: {
              productId,
              url: image.secure_url,
              alt: `${product.title} image`,
              sortOrder: (maxSortOrder?.sortOrder || 0) + 1,
            },
          });
        }),
      `${UPLOAD_FOLDER}/products/${productId}`
    );

    try {
      revalidateTag(`product-${productId}`, {});
      revalidateTag('products', {});
    } catch {
      log.warn('product_image_cache_revalidation_failed');
    }

    return {
      success: true,
      image: {
        id: listingImage.id,
        url: listingImage.url,
        alt: listingImage.alt,
        sortOrder: listingImage.sortOrder,
      },
    };
  } catch (error) {
    if (error instanceof ProductImageInputError) {
      return { success: false, error: error.message, status: error.status };
    }
    log.error('product_image_edit_upload_failed');
    return { success: false, error: 'Upload failed' };
  }
}

export async function deleteProductImage(imageId: string, productId: string) {
  try {
    const session = await auth();

    if (!session?.user?.email) {
      return { success: false, error: 'Unauthorized' };
    }

    const user = await prisma.user.findUnique({
      where: { email: session.user.email },
      include: { sellerProfile: true },
    });

    if (!user || user.role !== 'SELLER' || !user.sellerProfile) {
      return { success: false, error: 'Seller profile required' };
    }

    // Verify product ownership and image exists
    const image = await prisma.listingImage.findFirst({
      where: {
        id: imageId,
        product: {
          id: productId,
          sellerId: user.sellerProfile.id,
        },
      },
    });

    if (!image) {
      return { success: false, error: 'Image not found or access denied' };
    }

    const cloudDeleted = await removeListingImage(
      prisma,
      productId,
      user.sellerProfile.id,
      imageId
    );

    // Revalidate cache
    revalidateTag(`product-${productId}`, {});
    revalidateTag('products', {});

    return { success: true, cloudDeleted };
  } catch (error) {
    console.error('Error deleting product image:', error);
    return {
      success: false,
      error: error instanceof Error ? error.message : 'Delete failed',
    };
  }
}

export async function reorderProductImages(
  productId: string,
  imageIds: string[]
) {
  try {
    const session = await auth();

    if (!session?.user?.email) {
      return { success: false, error: 'Unauthorized' };
    }

    const user = await prisma.user.findUnique({
      where: { email: session.user.email },
      include: { sellerProfile: true },
    });

    if (!user || user.role !== 'SELLER' || !user.sellerProfile) {
      return { success: false, error: 'Seller profile required' };
    }

    // Verify product ownership
    const product = await prisma.product.findFirst({
      where: {
        id: productId,
        sellerId: user.sellerProfile.id,
      },
    });

    if (!product) {
      return { success: false, error: 'Product not found or access denied' };
    }

    // Update sort orders in transaction
    await withImageRevision(
      prisma,
      productId,
      user.sellerProfile!.id,
      async tx => {
        for (let i = 0; i < imageIds.length; i++) {
          await tx.listingImage.updateMany({
            where: {
              id: imageIds[i],
              productId,
            },
            data: { sortOrder: i + 1 },
          });
        }
      }
    );

    // Revalidate cache
    revalidateTag(`product-${productId}`, {});
    revalidateTag('products', {});

    return { success: true };
  } catch (error) {
    console.error('Error reordering product images:', error);
    return {
      success: false,
      error: error instanceof Error ? error.message : 'Reorder failed',
    };
  }
}

export async function updateProductImageAlt(
  imageId: string,
  productId: string,
  alt: string
) {
  try {
    const session = await auth();
    if (!session?.user?.email) return { success: false, error: 'Unauthorized' };

    const user = await prisma.user.findUnique({
      where: { email: session.user.email },
      include: { sellerProfile: true },
    });
    if (!user || user.role !== 'SELLER' || !user.sellerProfile)
      return { success: false, error: 'Seller profile required' };

    // Basic validation
    const trimmed = (alt || '').trim();
    if (trimmed.length > 200)
      return { success: false, error: 'Alt text too long (max 200 chars)' };

    // Ownership + existence
    const img = await prisma.listingImage.findFirst({
      where: {
        id: imageId,
        productId,
        product: { sellerId: user.sellerProfile.id },
      },
    });
    if (!img)
      return { success: false, error: 'Image not found or access denied' };

    await withImageRevision(
      prisma,
      productId,
      user.sellerProfile!.id,
      async tx => {
        await tx.listingImage.update({
          where: { id: imageId, productId },
          data: { alt: trimmed || null },
        });
      }
    );
    revalidateTag(`product-${productId}`, {});
    revalidateTag('products', {});
    return { success: true, alt: trimmed };
  } catch (error) {
    console.error('Error updating image alt:', error);
    return {
      success: false,
      error: error instanceof Error ? error.message : 'Update failed',
    };
  }
}
