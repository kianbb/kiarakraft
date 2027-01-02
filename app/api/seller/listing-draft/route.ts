import { NextResponse, type NextRequest } from 'next/server';
import { auth } from '@/lib/auth';
import { withCSRF } from '@/lib/csrf';
import { prisma } from '@/lib/prisma';
import { consumeRateLimit } from '@/lib/rate-limit-window';
import { draftListing, listingDraftConfig } from '@/lib/ai/gateway';
import { draftPhotos } from '@/lib/listing-draft-photos';
import { listingDraftInput, draftSuggestions } from '@/lib/listing-draft';
import { ProductInputError, readProductInput } from '@/lib/product-input';

export const runtime = 'nodejs';

const headers = { 'Cache-Control': 'private, no-store' };
function failure(error: string, status: number) {
  return NextResponse.json({ error }, { status, headers });
}

// No keys, policy amounts or model configuration go to the browser.
export async function GET() {
  const session = await auth();
  const user = session?.user;
  const enabled = !!(
    user?.role === 'SELLER' &&
    user.id &&
    listingDraftConfig(user.id)
  );
  return NextResponse.json({ enabled }, { headers });
}

export const POST = withCSRF(async (request: NextRequest) => {
  try {
    const session = await auth();
    const user = session?.user;
    if (!user?.id || !user.email || user.role !== 'SELLER')
      return failure('UNAUTHORIZED', 401);
    const { expectedUserId, productId, name, description, photos } =
      await readProductInput(request, listingDraftInput);
    if (expectedUserId !== user.id) return failure('ACCOUNT_CHANGED', 403);
    const seller = await prisma.sellerProfile.findUnique({
      where: { userId: user.id, user: { email: user.email, role: 'SELLER' } },
      select: { id: true },
    });
    if (!seller) return failure('ACCOUNT_CHANGED', 403);
    const config = listingDraftConfig(user.id);
    if (!config) return failure('UNAVAILABLE', 503);
    const limit = await consumeRateLimit(
      prisma,
      'user:' + user.id + ':/api/seller/listing-draft',
      60_000,
      5
    );
    if (!limit.allowed) return failure('LIMIT_EXCEEDED', 429);
    if (productId) {
      const product = await prisma.product.findFirst({
        where: { id: productId, sellerId: seller.id },
        select: { images: { select: { url: true } } },
      });
      if (!product) return failure('PRODUCT_MISSING', 404);
      if (photos.some(url => !product.images.some(image => image.url === url)))
        return failure('PHOTO_UNAVAILABLE', 403);
    }
    const images = await draftPhotos(
      photos,
      user.id,
      process.env.NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME,
      request.signal
    );
    if (!images) return failure('PHOTO_UNAVAILABLE', 422);
    const result = await draftListing(
      {
        userId: user.id,
        sellerText: [name, description].join('\n'),
        photos: images,
      },
      request.signal
    );
    if (!result.ok)
      return failure(result.code, result.code === 'LIMIT_EXCEEDED' ? 429 : 503);
    request.signal.throwIfAborted();
    const draft = await prisma.listingDraft.create({
      data: {
        sellerId: seller.id,
        productId,
        name,
        description,
        photos,
        content: result.data,
        ...config,
      },
      select: { id: true },
    });
    return NextResponse.json(
      { draftId: draft.id, ...draftSuggestions(result.data) },
      { headers }
    );
  } catch (error) {
    if (error instanceof ProductInputError)
      return failure(
        error.fields.contact ? 'CONTACT_DETAILS' : 'INVALID_INPUT',
        error.status
      );
    return failure('UNAVAILABLE', 503);
  }
});
