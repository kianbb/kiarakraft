import { isStagingDeployment } from '@/lib/deployment-policy';
import { transitionListing } from '@/lib/product-moderation';
import { recordDraftSave } from '@/lib/listing-draft';
import { recordEvent } from '@/lib/events';
import { scheduleDueJobs, scheduleJobs } from '@/lib/jobs/schedule';
import type { Prisma, Product } from '@prisma/client';
import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import {
  updateProductSchema,
  resolveCategory,
  changedTags,
  changedFacts,
  sellerProductWithFacts,
  ProductInputError,
  readProductInput,
} from '@/lib/product-input';
import {
  enqueueProductJobs,
  productSourceHash,
} from '@/lib/jobs/product-enqueue';

export const runtime = 'nodejs';

// Dynamic imports to avoid module loading failures in Next.js 16
const getSentry = () => import('@sentry/nextjs');
const getCache = () => import('@/lib/cache').then(m => m.revalidateProduct);
const getCSRF = () => import('@/lib/csrf').then(m => m.withCSRF);

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> | { id: string } }
) {
  try {
    const resolvedParams = await params;
    const productId = resolvedParams.id;

    const session = await auth();
    if (session?.user?.role === 'SELLER') scheduleDueJobs();

    if (!session?.user?.email || session.user.role !== 'SELLER') {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const Sentry = await getSentry();
    Sentry.setUser({ email: session.user.email });

    const user = await prisma.user.findUnique({
      where: { email: session.user.email },
      include: { sellerProfile: true },
    });

    if (!user || !user.sellerProfile) {
      return NextResponse.json({ error: 'User not found' }, { status: 404 });
    }

    const product = await prisma.product.findFirst({
      where: {
        id: productId,
        sellerId: user.sellerProfile.id,
      },
      include: {
        images: { orderBy: { sortOrder: 'asc' } },
        category: true,
        attributes: { select: { key: true, value: true } },
      },
    });

    if (!product) {
      return NextResponse.json({ error: 'Product not found' }, { status: 404 });
    }

    return NextResponse.json(sellerProductWithFacts(product));
  } catch (error) {
    console.error('❌ [API GET] Error fetching product:', error);
    const Sentry = await getSentry();
    Sentry.captureException(error);
    return NextResponse.json(
      { error: 'Failed to fetch product' },
      { status: 500 }
    );
  }
}

// Wrapper for PUT with CSRF protection
export async function PUT(
  request: NextRequest,
  context: { params: Promise<{ id: string }> | { id: string } }
) {
  const withCSRF = await getCSRF();
  const handler = withCSRF(async function (
    req: NextRequest,
    ctx: { params: Promise<{ id: string }> | { id: string } }
  ) {
    return handlePUT(req, ctx);
  });
  return handler(request, context);
}

// All mutations lock the owned product before touching dependent rows.
async function lockProduct(
  tx: Prisma.TransactionClient,
  id: string,
  sellerId: string
) {
  const [product] = await tx.$queryRaw<
    Pick<
      Product,
      | 'title'
      | 'description'
      | 'tags'
      | 'categoryId'
      | 'eligibilityStatus'
      | 'eligibilityReasons'
    >[]
  >`
    SELECT "title", "description", "tags", "categoryId", "eligibilityStatus", "eligibilityReasons" FROM "Product"
    WHERE "id" = ${id} AND "sellerId" = ${sellerId} FOR UPDATE
  `;
  return product;
}

async function handlePUT(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> | { id: string } }
) {
  try {
    const resolvedParams = await params;
    const productId = resolvedParams.id;

    const session = await auth();
    if (session?.user?.role === 'SELLER') scheduleDueJobs();

    if (!session?.user?.email || session.user.role !== 'SELLER') {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const Sentry = await getSentry();
    Sentry.setUser({ email: session.user.email });

    const user = await prisma.user.findUnique({
      where: { email: session.user.email },
      include: { sellerProfile: true },
    });

    if (!user || !user.sellerProfile) {
      return NextResponse.json({ error: 'User not found' }, { status: 404 });
    }

    const data = await readProductInput(request, updateProductSchema);
    if (
      data.expectedUserId !== undefined &&
      (data.expectedUserId !== session.user.id ||
        data.expectedUserId !== user.id)
    )
      return NextResponse.json({ error: 'ACCOUNT_CHANGED' }, { status: 403 });
    const manualReview = isStagingDeployment();
    const sellerProfile = user.sellerProfile;
    const nextActive =
      typeof data.active === 'boolean' ? data.active : undefined;
    const allowActive = user.sellerProfile.verified ? nextActive : undefined;

    const result = await prisma.$transaction(async tx => {
      const previous = await lockProduct(tx, productId, sellerProfile.id);
      if (!previous) return null;
      const categoryId = await resolveCategory(tx, data.category);
      const changes = data.facts
        ? changedFacts(
            data.facts,
            await tx.productAttribute.findMany({
              where: { productId },
              select: { key: true, value: true },
            })
          )
        : [];
      const textChanged =
        (data.title !== undefined && data.title !== previous.title) ||
        (data.description !== undefined &&
          data.description !== previous.description);
      const categoryChanged =
        categoryId !== undefined && categoryId !== previous.categoryId;
      const tags = changedTags(
        previous.tags,
        data.tagLocale,
        data.tags,
        data.keepCommaTags
      );
      const where = { id: productId, sellerId: sellerProfile.id };
      const inventory = { priceToman: data.priceToman, stock: data.stock };

      // Keep the revision, outstanding work and seller suggestions intact.
      if (
        previous.eligibilityStatus === 'APPROVED' &&
        data.active === undefined &&
        !textChanged &&
        !changes.length &&
        !categoryChanged &&
        tags === undefined
      ) {
        const product = await tx.product.update({ where, data: inventory });
        await recordDraftSave(tx, product, data, false);
        return { product, submitted: false };
      }

      for (const { key, value } of changes) {
        const where = { productId_key: { productId, key } };
        if (value)
          await tx.productAttribute.upsert({
            where,
            create: { productId, key, value },
            update: { value },
          });
        else await tx.productAttribute.delete({ where });
      }
      const updated = await tx.product.update({
        where,
        data: {
          title: data.title,
          description: data.description,
          ...inventory,
          categoryId,
          tags,
          ...(allowActive !== undefined ? { active: allowActive } : {}),
          revision: { increment: 1 },
          ...transitionListing(previous, {
            type: 'sellerSave',
            manualOnly: manualReview,
          }),
        },
      });
      await recordDraftSave(tx, updated, data, false);
      await tx.productEnhancementSuggestion.deleteMany({
        where: { productId },
      });
      if (textChanged)
        await tx.productTranslation.deleteMany({
          where: {
            productId,
            locale: 'en',
            // Unversioned English may be original seller copy.
            sourceHash: { not: null, notIn: [productSourceHash(updated)] },
          },
        });
      const needsTranslation = !(await tx.productTranslation.findUnique({
        where: { productId_locale: { productId, locale: 'en' } },
        select: { id: true },
      }));
      if (!manualReview)
        await enqueueProductJobs(tx, updated, data.useAI, needsTranslation);
      await recordEvent(tx, {
        type: 'LISTING_SUBMITTED',
        actorRole: 'SELLER',
        actorId: user.id,
        productId,
        sellerId: sellerProfile.id,
      });
      return { product: updated, submitted: true };
    });
    if (!result)
      return NextResponse.json({ error: 'Product not found' }, { status: 404 });
    if (result.submitted && !manualReview) scheduleJobs();

    // Revalidate cache
    try {
      const revalidateProduct = await getCache();
      await revalidateProduct(productId);
    } catch (e) {
      console.warn('Cache revalidation failed:', e);
    }

    return NextResponse.json(result.product);
  } catch (error) {
    if (error instanceof ProductInputError) {
      return NextResponse.json(
        { error: error.message, fields: error.fields },
        { status: error.status }
      );
    }
    console.error('Error updating product:', error);
    const Sentry = await getSentry();
    Sentry.captureException(error);
    return NextResponse.json(
      { error: 'Failed to update product' },
      { status: 500 }
    );
  }
}

// Wrapper for DELETE with CSRF protection
export async function DELETE(
  request: NextRequest,
  context: { params: Promise<{ id: string }> | { id: string } }
) {
  const withCSRF = await getCSRF();
  const handler = withCSRF(async function (
    req: NextRequest,
    ctx: { params: Promise<{ id: string }> | { id: string } }
  ) {
    return handleDELETE(req, ctx);
  });
  return handler(request, context);
}

async function handleDELETE(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> | { id: string } }
) {
  try {
    const resolvedParams = await params;
    const productId = resolvedParams.id;

    const session = await auth();
    if (session?.user?.role === 'SELLER') scheduleDueJobs();

    if (!session?.user?.email || session.user.role !== 'SELLER') {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const Sentry = await getSentry();
    Sentry.setUser({ email: session.user.email });

    const user = await prisma.user.findUnique({
      where: { email: session.user.email },
      include: { sellerProfile: true },
    });

    if (!user || !user.sellerProfile) {
      return NextResponse.json({ error: 'User not found' }, { status: 404 });
    }

    const product = await prisma.product.findFirst({
      where: {
        id: productId,
        sellerId: user.sellerProfile.id,
      },
    });

    if (!product) {
      const productExists = await prisma.product.findUnique({
        where: { id: productId },
        select: { id: true, sellerId: true },
      });

      if (productExists) {
        return NextResponse.json(
          { error: 'You do not have permission to delete this product' },
          { status: 403 }
        );
      }
      return NextResponse.json({ error: 'Product not found' }, { status: 404 });
    }

    const sellerId = user.sellerProfile.id;
    const deleted = await prisma.$transaction(async tx => {
      if (!(await lockProduct(tx, productId, sellerId))) return false;
      await tx.cartItem.deleteMany({ where: { productId } });
      await tx.wishlistItem.deleteMany({ where: { productId } });
      await tx.review.deleteMany({ where: { productId } });
      await tx.productTranslation.deleteMany({ where: { productId } });
      await tx.listingImage.deleteMany({ where: { productId } });
      await tx.product.delete({ where: { id: productId, sellerId } });
      return true;
    });
    if (!deleted)
      return NextResponse.json({ error: 'Product not found' }, { status: 404 });

    try {
      const revalidateProduct = await getCache();
      await revalidateProduct(productId);
    } catch (e) {
      console.warn('Cache revalidation failed:', e);
    }

    return NextResponse.json({ message: 'Product deleted successfully' });
  } catch (error) {
    console.error('Error deleting product:', error);
    const Sentry = await getSentry();
    Sentry.captureException(error);
    return NextResponse.json(
      { error: 'Failed to delete product' },
      { status: 500 }
    );
  }
}
