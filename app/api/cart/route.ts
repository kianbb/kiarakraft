import { listingLocale } from '@/lib/listing-title';
import { lockListingSnapshot } from '@/lib/orderStock';
import { readJsonObject } from '@/lib/json-input';
import { log } from '@/lib/log';
import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { cartItemSelect, cartLine } from '@/lib/cart';
import { withCSRF } from '@/lib/csrf';
import {
  withRateLimit,
  cartReadRateLimit,
  cartChangeRateLimit,
} from '@/lib/rateLimit';
import * as Sentry from '@sentry/nextjs';

export const GET = withRateLimit(
  cartReadRateLimit,
  async function GET(request: NextRequest) {
    try {
      const session = await auth();

      if (!session?.user?.email) {
        return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
      }
      // Attach user context for observability
      Sentry.setUser({ email: session.user.email });

      const user = await prisma.user.findUnique({
        where: { email: session.user.email },
      });

      if (!user) {
        return NextResponse.json({ error: 'Not found' }, { status: 404 });
      }

      // Keep publication and the separately loaded gallery on the same snapshot.
      const cartItems = await prisma.$transaction(
        tx =>
          tx.cartItem.findMany({
            where: { cart: { userId: user.id } },
            select: cartItemSelect,
          }),
        { isolationLevel: 'RepeatableRead' }
      );
      return NextResponse.json(
        cartItems.map(item => cartLine(item, listingLocale(request.url))),
        {
          headers: { 'Cache-Control': 'private, no-store' },
        }
      );
    } catch (error) {
      log.error('cart.fetch_failed', { error });
      Sentry.captureException(error);
      return NextResponse.json(
        { error: 'Failed to fetch cart' },
        { status: 500 }
      );
    }
  }
);

export const POST = withRateLimit(
  cartChangeRateLimit,
  withCSRF(async function (request: NextRequest) {
    try {
      const session = await auth();

      if (!session?.user?.email) {
        return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
      }
      // Attach user context for observability
      Sentry.setUser({ email: session.user.email });

      const user = await prisma.user.findUnique({
        where: { email: session.user.email },
      });

      if (!user) {
        return NextResponse.json({ error: 'Not found' }, { status: 404 });
      }

      const json = await readJsonObject(request);
      if (!json.ok) return json.response;
      const { productId, quantity } = json.data;

      // Two first requests can arrive together, so an existing cart is no error.
      await prisma.cart.createMany({
        data: { userId: user.id },
        skipDuplicates: true,
      });
      const cart = await prisma.cart.findUniqueOrThrow({
        where: { userId: user.id },
        select: { id: true },
      });

      // Input validation and bounds checking
      if (
        !productId ||
        typeof productId !== 'string' ||
        productId.length > 50
      ) {
        return NextResponse.json(
          { error: 'Invalid product ID' },
          { status: 400 }
        );
      }

      if (
        typeof quantity !== 'number' ||
        !Number.isInteger(quantity) ||
        quantity <= 0 ||
        quantity > 1000
      ) {
        return NextResponse.json(
          { error: 'Invalid quantity. Must be between 1 and 1000.' },
          { status: 400 }
        );
      }

      // Use transaction to prevent race conditions
      try {
        const cartItem = await prisma.$transaction(async tx => {
          // One addition at a time per cart, so none is lost and the limit holds.
          // Always before the product lock. Checkout never locks the cart row.
          await tx.$queryRaw`SELECT id FROM "Cart" WHERE id = ${cart.id} FOR NO KEY UPDATE`;

          // Check cart item limit to prevent resource exhaustion
          const cartItemCount = await tx.cartItem.count({
            where: { cartId: cart.id },
          });

          const MAX_CART_ITEMS = 50;
          if (cartItemCount >= MAX_CART_ITEMS) {
            throw new Error(
              `Maximum of ${MAX_CART_ITEMS} items allowed in cart`
            );
          }

          const currentProduct = await lockListingSnapshot(tx, productId);
          if (!currentProduct) return null;

          if (currentProduct.stock < quantity) {
            throw new Error('Insufficient stock');
          }

          const key = { cartId: cart.id, productId };
          const existing = await tx.cartItem.findUnique({
            where: { cartId_productId: key },
          });
          const newQuantity = (existing?.quantity ?? 0) + quantity;
          if (newQuantity > currentProduct.stock) {
            throw new Error('Insufficient stock for requested quantity');
          }
          const { snapshotTitle, snapshotTitleEn, snapshotImageUrl } =
            currentProduct;
          const data = {
            quantity: newQuantity,
            snapshotTitle,
            snapshotTitleEn,
            snapshotImageUrl,
          };
          return existing
            ? tx.cartItem.update({
                where: { id: existing.id },
                data,
                select: cartItemSelect,
              })
            : tx.cartItem.create({
                data: { ...key, ...data },
                select: cartItemSelect,
              });
        });
        if (!cartItem)
          return NextResponse.json({ error: 'Not found' }, { status: 404 });
        return NextResponse.json(
          cartLine(cartItem, listingLocale(request.url))
        );
      } catch (error) {
        if (error instanceof Error && error.message.includes('stock')) {
          return NextResponse.json({ error: error.message }, { status: 400 });
        }
        throw error;
      }
    } catch (error) {
      log.error('cart.add_failed', { error });
      Sentry.captureException(error);
      return NextResponse.json(
        { error: 'Failed to add to cart' },
        { status: 500 }
      );
    }
  })
);
