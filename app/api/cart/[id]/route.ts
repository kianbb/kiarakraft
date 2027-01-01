import { listingLocale } from '@/lib/listing-title';
import { readJsonObject } from '@/lib/json-input';
import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { lockListingSnapshot } from '@/lib/orderStock';
import { cartItemSelect, cartLine } from '@/lib/cart';
import { validateCSRF } from '@/lib/csrf';
import { cartChangeRateLimit, withRateLimit } from '@/lib/rateLimit';

export const PUT = withRateLimit(cartChangeRateLimit, updateCartItem);
export const DELETE = withRateLimit(cartChangeRateLimit, removeCartItem);

async function updateCartItem(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  // CSRF validation
  if (!validateCSRF(request)) {
    return NextResponse.json(
      { error: 'CSRF validation failed' },
      { status: 403 }
    );
  }
  try {
    const { id } = await params;
    if (typeof id !== 'string' || !id.trim()) {
      return NextResponse.json(
        { error: 'Cart item not found' },
        { status: 404 }
      );
    }
    const session = await auth();

    if (!session?.user?.email) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const user = await prisma.user.findUnique({
      where: { email: session.user.email },
    });

    if (!user) {
      return NextResponse.json({ error: 'User not found' }, { status: 404 });
    }

    const json = await readJsonObject(request);
    if (!json.ok) return json.response;
    const { quantity } = json.data;
    if (typeof quantity !== 'number' || !Number.isInteger(quantity)) {
      return NextResponse.json({ error: 'Invalid quantity' }, { status: 400 });
    }

    const cartItem = await prisma.cartItem.findFirst({
      where: {
        id,
        cart: { userId: user.id },
      },
      select: { productId: true },
    });

    if (!cartItem) {
      return NextResponse.json(
        { error: 'Cart item not found' },
        { status: 404 }
      );
    }

    if (quantity <= 0) {
      await prisma.cartItem.delete({ where: { id } });
      return NextResponse.json({ message: 'Item removed from cart' });
    }

    return await prisma.$transaction(async tx => {
      const product = await lockListingSnapshot(tx, cartItem.productId);
      if (!product) {
        return NextResponse.json(
          { error: 'Cart item not found' },
          { status: 404 }
        );
      }
      if (product.stock < quantity) {
        return NextResponse.json(
          { error: 'Insufficient stock' },
          { status: 400 }
        );
      }
      const updatedItem = await tx.cartItem.update({
        where: { id },
        data: {
          quantity,
          snapshotTitle: product.snapshotTitle,
          snapshotTitleEn: product.snapshotTitleEn,
          snapshotImageUrl: product.snapshotImageUrl,
        },
        select: cartItemSelect,
      });
      return NextResponse.json(
        cartLine(updatedItem, listingLocale(request.url))
      );
    });
  } catch (error) {
    console.error('Error updating cart item:', error);
    return NextResponse.json(
      { error: 'Failed to update cart item' },
      { status: 500 }
    );
  }
}

async function removeCartItem(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  // CSRF validation
  if (!validateCSRF(request)) {
    return NextResponse.json(
      { error: 'CSRF validation failed' },
      { status: 403 }
    );
  }
  try {
    const { id } = await params;
    if (typeof id !== 'string' || !id.trim()) {
      return NextResponse.json(
        { error: 'Cart item not found' },
        { status: 404 }
      );
    }
    const session = await auth();

    if (!session?.user?.email) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const user = await prisma.user.findUnique({
      where: { email: session.user.email },
    });

    if (!user) {
      return NextResponse.json({ error: 'User not found' }, { status: 404 });
    }

    await prisma.cartItem.deleteMany({
      where: {
        id,
        cart: { userId: user.id },
      },
    });

    return NextResponse.json({ message: 'Item removed from cart' });
  } catch (error) {
    console.error('Error removing cart item:', error);
    return NextResponse.json(
      { error: 'Failed to remove cart item' },
      { status: 500 }
    );
  }
}
