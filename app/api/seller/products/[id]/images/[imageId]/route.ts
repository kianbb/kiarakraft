import { isListingText, PRODUCT_INPUT_LIMITS } from '@/lib/product-fields';
import { readJsonObject } from '@/lib/json-input';
import { scheduleDueJobs } from '@/lib/jobs/schedule';
import { NextRequest, NextResponse } from 'next/server';
import { withImageRevision } from '@/lib/jobs/product-enqueue';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { withRateLimit, uploadRateLimit } from '@/lib/rateLimit';
import { LastPhotoError, removeListingImage } from '@/lib/product-image-delete';
import { withCSRF } from '@/lib/csrf';

export const runtime = 'nodejs';

// Delete a single image by ID if seller owns the product
export const DELETE = withRateLimit(
  uploadRateLimit,
  withCSRF(async function (
    request: NextRequest,
    {
      params: routeParams,
    }: { params: Promise<{ id: string; imageId: string }> }
  ) {
    const params = await routeParams;
    try {
      const session = await auth();
      if (session?.user?.role === 'SELLER') scheduleDueJobs();
      if (!session?.user?.email) {
        return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
      }

      const user = await prisma.user.findUnique({
        where: { email: session.user.email },
        include: { sellerProfile: true },
      });
      if (!user || user.role !== 'SELLER' || !user.sellerProfile) {
        return NextResponse.json(
          { error: 'Seller profile required' },
          { status: 403 }
        );
      }

      const productId = params.id;
      const imageId = params.imageId;

      const product = await prisma.product.findUnique({
        where: { id: productId },
        select: { id: true, sellerId: true },
      });
      if (!product || product.sellerId !== user.sellerProfile.id) {
        return NextResponse.json(
          { error: 'Product not found or not owned by seller' },
          { status: 404 }
        );
      }

      const image = await prisma.listingImage.findUnique({
        where: { id: imageId },
      });
      if (!image || image.productId !== productId) {
        return NextResponse.json({ error: 'Image not found' }, { status: 404 });
      }

      const cloudDeleted = await removeListingImage(
        prisma,
        productId,
        imageId,
        { sellerId: user.sellerProfile.id, userId: user.id }
      );
      return NextResponse.json({ success: true, cloudDeleted });
    } catch (error) {
      if (error instanceof LastPhotoError)
        return NextResponse.json({ error: 'LAST_PHOTO' }, { status: 409 });
      console.error('Delete image error:', error);
      return NextResponse.json({ error: 'Delete failed' }, { status: 500 });
    }
  })
);

// Update image alt text
export const PATCH = withRateLimit(
  uploadRateLimit,
  withCSRF(async function (
    request: NextRequest,
    {
      params: routeParams,
    }: { params: Promise<{ id: string; imageId: string }> }
  ) {
    const params = await routeParams;
    try {
      const session = await auth();
      if (session?.user?.role === 'SELLER') scheduleDueJobs();
      if (!session?.user?.email)
        return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

      const user = await prisma.user.findUnique({
        where: { email: session.user.email },
        include: { sellerProfile: true },
      });
      if (!user || user.role !== 'SELLER' || !user.sellerProfile)
        return NextResponse.json(
          { error: 'Seller profile required' },
          { status: 403 }
        );

      const productId = params.id;
      const imageId = params.imageId;
      const json = await readJsonObject(request);
      if (!json.ok) return json.response;
      const { alt } = json.data;
      if (
        alt != null &&
        (typeof alt !== 'string' ||
          alt.length > PRODUCT_INPUT_LIMITS.imageAlt ||
          !isListingText(alt))
      ) {
        return NextResponse.json(
          { error: 'Invalid alt text' },
          { status: 400 }
        );
      }
      const trimmed = (alt ?? '').trim();
      const product = await prisma.product.findUnique({
        where: { id: productId },
        select: { id: true, sellerId: true },
      });
      if (!product || product.sellerId !== user.sellerProfile.id)
        return NextResponse.json(
          { error: 'Product not found or not owned by seller' },
          { status: 404 }
        );

      const image = await prisma.listingImage.findUnique({
        where: { id: imageId },
      });
      if (!image || image.productId !== productId)
        return NextResponse.json({ error: 'Image not found' }, { status: 404 });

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
      return NextResponse.json({ success: true, alt: trimmed });
    } catch (error) {
      console.error('Update image alt error:', error);
      return NextResponse.json({ error: 'Update failed' }, { status: 500 });
    }
  })
);
