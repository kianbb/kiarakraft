import { scheduleJobs } from '@/lib/jobs/schedule';
import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import {
  updateProductSchema,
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
const getProgress = () =>
  import('@/lib/progress-messages').then(m => m.getBilingualProgress);
const getCSRF = () => import('@/lib/csrf').then(m => m.withCSRF);

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> | { id: string } }
) {
  try {
    const resolvedParams = await params;
    const productId = resolvedParams.id;

    console.log('🔍 [API GET] Fetching product:', productId);

    const session = await auth();

    if (!session?.user?.email || session.user.role !== 'SELLER') {
      console.log('❌ [API GET] Unauthorized access attempt');
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const Sentry = await getSentry();
    Sentry.setUser({ email: session.user.email });

    const user = await prisma.user.findUnique({
      where: { email: session.user.email },
      include: { sellerProfile: true },
    });

    if (!user || !user.sellerProfile) {
      console.log('❌ [API GET] User or seller profile not found');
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
      },
    });

    if (!product) {
      console.log('❌ [API GET] Product not found or not owned by seller');
      return NextResponse.json({ error: 'Product not found' }, { status: 404 });
    }

    console.log('✅ [API GET] Product found:', product.title);
    return NextResponse.json(product);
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

async function handlePUT(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> | { id: string } }
) {
  try {
    const resolvedParams = await params;
    const productId = resolvedParams.id;

    console.log('🔍 [API PUT] Updating product:', productId);

    const session = await auth();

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
    const useAI = data.useAI;

    if (
      (data.title?.length || 0) > 200 ||
      (data.description?.length || 0) > 5000
    ) {
      return NextResponse.json({ error: 'Input too long' }, { status: 400 });
    }

    const suspicious =
      /<script|https?:\/\//i.test(data.description || '') ||
      /(?:viagra|casino|bet)/i.test(data.description || '');
    if (suspicious) {
      return NextResponse.json(
        { error: 'Content not allowed' },
        { status: 400 }
      );
    }

    const sellerProfile = user.sellerProfile;
    const product = await prisma.product.findFirst({
      where: { id: productId, sellerId: sellerProfile.id },
      select: { id: true },
    });

    if (!product) {
      return NextResponse.json({ error: 'Product not found' }, { status: 404 });
    }

    const nextActive =
      typeof data.active === 'boolean' ? data.active : undefined;
    const allowActive = user.sellerProfile.verified ? nextActive : undefined;

    const getBilingualProgress = await getProgress();
    const updatedProduct = await prisma.$transaction(async tx => {
      const updated = await tx.product.update({
        where: { id: productId, sellerId: sellerProfile.id },
        data: {
          title: data.title,
          description: data.description,
          priceToman: data.priceToman,
          stock: data.stock,
          ...(allowActive !== undefined ? { active: allowActive } : {}),
          revision: { increment: 1 },
          eligibilityStatus: 'PENDING',
          eligibilityConfidence: null,
          eligibilityReasons: getBilingualProgress('step1'),
        },
      });
      await tx.productEnhancementSuggestion.deleteMany({
        where: { productId },
      });
      await tx.productTranslation.deleteMany({
        where: {
          productId,
          locale: 'en',
          OR: [
            { sourceHash: null },
            { sourceHash: { not: productSourceHash(updated) } },
          ],
        },
      });
      await enqueueProductJobs(tx, updated, useAI);
      return updated;
    });
    scheduleJobs();

    // Revalidate cache
    try {
      const revalidateProduct = await getCache();
      await revalidateProduct(productId);
    } catch (e) {
      console.warn('Cache revalidation failed:', e);
    }

    return NextResponse.json(updatedProduct);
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

    console.log('🔍 [API DELETE] Deleting product:', productId);

    const session = await auth();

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

    await prisma.$transaction(async tx => {
      await tx.cartItem.deleteMany({ where: { productId } });
      await tx.wishlistItem.deleteMany({ where: { productId } });
      await tx.review.deleteMany({ where: { productId } });
      await tx.productTranslation.deleteMany({ where: { productId } });
      await tx.listingImage.deleteMany({ where: { productId } });
      await tx.product.delete({ where: { id: productId } });
    });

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
