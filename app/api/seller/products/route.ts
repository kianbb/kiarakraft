import { isStagingDeployment } from '@/lib/deployment-policy';
import { newListing } from '@/lib/product-moderation';
import { recordDraftSave } from '@/lib/listing-draft';
import { recordEvent } from '@/lib/events';
import { scheduleDueJobs, scheduleJobs } from '@/lib/jobs/schedule';
import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import {
  createProductSchema,
  ownsListingImages,
  changedFacts,
  sellerProductWithFacts,
  resolveCategory,
  ProductInputError,
  readProductInput,
} from '@/lib/product-input';
import { enqueueProductJobs } from '@/lib/jobs/product-enqueue';
import { withRateLimit, sellerProductRateLimit } from '@/lib/rateLimit';
import * as Sentry from '@sentry/nextjs';
import { withCSRF } from '@/lib/csrf';

export const runtime = 'nodejs';

// Note: Rate limiter removed from GET - it was calling auth() twice which breaks
// in Next.js 16 due to async cookies() changes. The Stats API (without rate limiter) works fine.
export async function GET(request: NextRequest) {
  try {
    const session = await auth();
    if (session?.user?.role === 'SELLER') scheduleDueJobs();

    if (!session?.user?.email || session.user.role !== 'SELLER') {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const user = await prisma.user.findUnique({
      where: { email: session.user.email },
      include: { sellerProfile: true },
    });

    if (!user || !user.sellerProfile) {
      return NextResponse.json({ error: 'User not found' }, { status: 404 });
    }

    const { searchParams } = new URL(request.url);
    const limitParam = searchParams.get('limit');
    const limit = limitParam
      ? Math.min(Math.max(1, parseInt(limitParam)), 100)
      : 50;

    const products = await prisma.product.findMany({
      where: { sellerId: user.sellerProfile.id },
      include: {
        images: {
          orderBy: { sortOrder: 'asc' },
        },
      },
      orderBy: { createdAt: 'desc' },
      take: limit,
    });

    // Disable caching for this dynamic endpoint
    return NextResponse.json(products, {
      headers: {
        'Cache-Control': 'no-store, must-revalidate',
      },
    });
  } catch (error) {
    Sentry.captureException(error);
    console.error('Error fetching seller products:', error);
    return NextResponse.json(
      { error: 'Failed to fetch products' },
      { status: 500 }
    );
  }
}

export const POST = withRateLimit(
  sellerProductRateLimit,
  withCSRF(async function (request: NextRequest) {
    try {
      const session = await auth();

      if (!session?.user?.email || session.user.role !== 'SELLER') {
        return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
      }

      const user = await prisma.user.findUnique({
        where: { email: session.user.email },
        include: { sellerProfile: true },
      });

      if (!user || !user.sellerProfile) {
        return NextResponse.json({ error: 'User not found' }, { status: 404 });
      }

      const data = await readProductInput(request, createProductSchema);
      if (
        data.expectedUserId !== undefined &&
        (data.expectedUserId !== session.user.id ||
          data.expectedUserId !== user.id)
      )
        return NextResponse.json({ error: 'ACCOUNT_CHANGED' }, { status: 403 });
      if (
        !ownsListingImages(
          data.images,
          user.id,
          process.env.NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME
        )
      )
        return NextResponse.json(
          { error: 'PHOTO_UNAVAILABLE' },
          { status: 403 }
        );
      scheduleDueJobs();
      const manualReview = isStagingDeployment();
      const sellerProfile = user.sellerProfile;

      const product = await prisma.$transaction(async tx => {
        const categoryId = await resolveCategory(tx, data.category);
        const created = await tx.product.create({
          data: {
            title: data.name,
            description: data.description,
            attributes: data.facts
              ? { create: changedFacts(data.facts) }
              : undefined,
            priceToman: data.price,
            stock: data.stock,
            slug: data.slug || generateSlug(data.name),
            categoryId,
            tags: data.tags,
            sellerId: sellerProfile.id,
            active: sellerProfile.verified,
            ...newListing(manualReview),
          },
        });

        if (data.images.length) {
          await tx.listingImage.createMany({
            data: data.images.map((img, index) => ({
              productId: created.id,
              url: img.url,
              alt: img.alt ?? data.name,
              sortOrder: img.sortOrder ?? index,
            })),
          });
        }
        await recordDraftSave(tx, created, data, true);
        if (!manualReview) await enqueueProductJobs(tx, created, data.useAI);
        const attribution = {
          actorRole: 'SELLER',
          actorId: user.id,
          productId: created.id,
          sellerId: created.sellerId,
        } as const;
        await recordEvent(tx, { ...attribution, type: 'LISTING_CREATED' });
        await recordEvent(tx, { ...attribution, type: 'LISTING_SUBMITTED' });
        return tx.product.findUniqueOrThrow({
          where: { id: created.id },
          include: {
            images: { orderBy: { sortOrder: 'asc' } },
            attributes: { select: { key: true, value: true } },
          },
        });
      });

      if (!manualReview) scheduleJobs();
      return NextResponse.json({
        ...sellerProductWithFacts(product),
        message:
          'Product is under review. You will be notified once the review is complete.',
      });
    } catch (error) {
      if (error instanceof ProductInputError) {
        return NextResponse.json(
          { error: error.message, fields: error.fields },
          { status: error.status }
        );
      }
      Sentry.captureException(error);
      return NextResponse.json(
        { error: 'Failed to create product' },
        { status: 500 }
      );
    }
  })
);

function generateSlug(input: string) {
  // Generate base slug
  let slug = input
    .toString()
    .trim()
    .toLowerCase()
    // Replace Persian spaces and punctuation too
    .replace(/[\s\u200c]+/g, '-')
    .replace(/[^a-z0-9\-]/g, '')
    .replace(/\-+/g, '-')
    .replace(/^\-+|\-+$/g, '');

  // If slug is empty (e.g., all Persian text), use a random string
  if (!slug) {
    slug = 'product';
  }

  // Add a random suffix to ensure uniqueness
  const randomSuffix = Math.random().toString(36).substring(2, 8);
  return `${slug}-${randomSuffix}`;
}
