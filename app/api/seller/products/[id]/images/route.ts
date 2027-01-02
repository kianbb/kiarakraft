import { readJsonObject } from '@/lib/json-input';
import { scheduleDueJobs } from '@/lib/jobs/schedule';
import {
  ImageOrderError,
  reorderProductImages,
} from '@/lib/product-image-order';
import { NextRequest, NextResponse } from 'next/server';
import { withImageRevision } from '@/lib/jobs/product-enqueue';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { withRateLimit, uploadRateLimit } from '@/lib/rateLimit';
import { withCSRF } from '@/lib/csrf';
import { isStagingDeployment } from '@/lib/deployment-policy';
import {
  nextPhotoPosition,
  checkUploadAccount,
  ProductImageInputError,
  readImageMultipart,
  readAdjustment,
  readProductImage,
  readUploadId,
  savedUpload,
} from '@/lib/product-image-input';
import { publishProductImages } from '@/lib/product-image-publish';
import { log } from '@/lib/log';

const MAX_BATCH_FILES = 5;

class RepeatUpload extends Error {
  constructor(
    readonly image: NonNullable<Awaited<ReturnType<typeof savedUpload>>>
  ) {
    super('Photo already saved');
  }
}

export const runtime = 'nodejs';

const limitedUpload = withRateLimit(
  uploadRateLimit,
  withCSRF(async function (
    request: NextRequest,
    { params }: { params: Promise<{ id: string }> | { id: string } }
  ) {
    try {
      // Handle params as Promise (Next.js 15 change)
      const resolvedParams = await params;
      const productId = resolvedParams.id;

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

      const formData = await readImageMultipart(request);
      checkUploadAccount(formData, session.user.id);
      const uploadId = readUploadId(formData);
      const files = formData.getAll('files');
      if (files.length === 0 || files.length > MAX_BATCH_FILES) {
        return NextResponse.json(
          { error: 'Upload between one and five image files' },
          { status: 400 }
        );
      }
      const adjustment = readAdjustment(formData, files);
      if (uploadId) {
        const saved = await savedUpload(prisma, productId, uploadId);
        if (saved) {
          if (adjustment) await readProductImage(files[0], adjustment);
          return NextResponse.json({
            success: true,
            alreadySaved: true,
            images: [saved],
          });
        }
      }
      const results = await publishProductImages(
        files,
        user.id,
        images =>
          withImageRevision(prisma, productId, product.sellerId, async tx => {
            if (uploadId) {
              const saved = await savedUpload(tx, productId, uploadId);
              // Roll back this revision and clean up both new assets if another
              // attempt committed while we were uploading.
              if (saved) throw new RepeatUpload(saved);
            }
            let nextSort = await nextPhotoPosition(
              tx,
              productId,
              images.length
            );
            const created = [];
            for (const image of images) {
              created.push(
                await tx.listingImage.create({
                  data: {
                    productId,
                    url: image.secure_url,
                    sortOrder: nextSort++,
                  },
                  select: {
                    id: true,
                    url: true,
                    sortOrder: true,
                    alt: !!uploadId,
                  },
                })
              );
            }
            return created;
          }),
        { uploadId, adjustment }
      );

      return NextResponse.json({ success: true, images: results });
    } catch (error) {
      if (error instanceof RepeatUpload)
        return NextResponse.json({
          success: true,
          alreadySaved: true,
          images: [error.image],
        });
      if (error instanceof ProductImageInputError) {
        return NextResponse.json(
          { error: error.message },
          { status: error.status }
        );
      }
      log.error('product_image_batch_upload_failed');
      return NextResponse.json({ error: 'Upload failed' }, { status: 500 });
    }
  })
);

// Upload one or more images for a seller's product.
export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
): Promise<Response> {
  if (isStagingDeployment()) {
    return NextResponse.json(
      { error: 'Image uploads are disabled in staging' },
      { status: 403 }
    );
  }
  return limitedUpload(request, context);
}

// Reorder images by providing an array of { id, sortOrder }
export const PATCH = withRateLimit(
  uploadRateLimit,
  withCSRF(async function (
    request: NextRequest,
    { params: routeParams }: { params: Promise<{ id: string }> }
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

      const json = await readJsonObject(request);
      if (!json.ok) return json.response;
      const body = json.data;
      await reorderProductImages(
        prisma,
        productId,
        body?.order,
        product.sellerId
      );

      return NextResponse.json({ success: true });
    } catch (error) {
      if (error instanceof ImageOrderError) {
        return NextResponse.json(
          { error: error.message },
          { status: error.status }
        );
      }
      console.error('Reorder images error:', error);
      return NextResponse.json({ error: 'Reorder failed' }, { status: 500 });
    }
  })
);
