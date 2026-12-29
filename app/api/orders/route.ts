import { readJsonObject } from '@/lib/json-input';
import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { recordEvent } from '@/lib/events';
import { withRateLimit, orderRateLimit } from '@/lib/rateLimit';
import { withCSRF } from '@/lib/csrf';
import { z } from 'zod';
import { SHIPPING_METHODS, SHIPPING_PRICES } from '@/lib/shipping';
import { cartItemSelect, cartLine, type CartLine } from '@/lib/cart';
import {
  listingLocale,
  listingTitleTranslations,
  snapshotListingTitle,
} from '@/lib/listing-title';
import { availableForCheckout } from '@/lib/product-moderation';
import {
  collectPreflightIssues,
  type PreflightIssue,
} from '@/lib/orderPreflight';

class CartConflict extends Error {
  constructor(
    readonly itemIds: string[],
    readonly details: PreflightIssue[] = [],
    readonly cartId?: string,
    readonly selectedIds?: string[]
  ) {
    super('Stock validation failed');
  }
}

// Validation schema for order creation
const createOrderSchema = z.object({
  itemIds: z.array(z.string().max(100)).min(1).max(50).optional(),
  addressId: z.string().max(50),
  shippingMethod: z.enum(SHIPPING_METHODS),
});

export const POST = withRateLimit(
  orderRateLimit,
  withCSRF(async function (request: NextRequest) {
    try {
      const session = await auth();

      if (!session?.user?.email) {
        return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
      }

      const user = await prisma.user.findUnique({
        where: { email: session.user.email },
      });

      if (!user) {
        return NextResponse.json({ error: 'Not found' }, { status: 404 });
      }

      const json = await readJsonObject(request);
      if (!json.ok) return json.response;
      const body = json.data;
      const validation = createOrderSchema.safeParse(body);

      if (!validation.success) {
        return NextResponse.json(
          { error: 'Invalid order data', details: validation.error.issues },
          { status: 400 }
        );
      }

      const { addressId, shippingMethod, itemIds } = validation.data;
      const locale = listingLocale(request.url);
      const shippingPrice = SHIPPING_PRICES[shippingMethod];

      // Validate address belongs to user
      const address = await prisma.address.findFirst({
        where: { id: addressId, userId: user.id },
      });

      if (!address) {
        return NextResponse.json({ error: 'Invalid address' }, { status: 400 });
      }

      // Get cart items with proper typing
      const cart = await prisma.cart.findUnique({
        where: { userId: user.id },
        include: {
          items: {
            // A listing made public again after the checkout page loaded
            // must not be added to the buyer's purchase without consent.
            where: itemIds ? { id: { in: itemIds } } : undefined,
            orderBy: { productId: 'asc' },
          },
        },
      });

      if (!cart || cart.items.length === 0) {
        if (itemIds) throw new CartConflict(itemIds);
        return NextResponse.json({ error: 'Cart is empty' }, { status: 400 });
      }

      const cartItems = cart.items;

      // Create order in a transaction with stock validation and price verification
      const order = await prisma.$transaction(async tx => {
        // Lock and verify products with current prices
        const currentProducts = await Promise.all(
          cartItems.map(async item => {
            // Use raw query to lock the product row
            const products = await tx.$queryRaw<
              Array<{
                id: string;
                priceToman: number;
                stock: number;
                active: boolean;
                isTest: boolean;
                eligibilityStatus: string;
                title: string;
              }>
            >`
              SELECT id, "priceToman", stock, active, "isTest", "eligibilityStatus", title
              FROM "Product"
              WHERE id = ${item.productId}
              FOR UPDATE
            `;

            return products[0];
          })
        );

        const selected = cartItems.map((item, index) => ({
          ...item,
          product: currentProducts[index],
        }));
        // Legacy callers omit itemIds and only order available lines. An
        // explicit selection must succeed in full, even if a line disappeared.
        const lines = itemIds
          ? selected
          : selected.filter(
              ({ product }) => product && availableForCheckout(product)
            );
        if (!lines.length) {
          throw new CartConflict(
            selected.map(item => item.id),
            collectPreflightIssues(selected, locale),
            cart.id
          );
        }
        const issues = collectPreflightIssues(lines, locale);
        const blocked = new Set(issues.map(issue => issue.productId));
        const validIds = new Set(
          lines
            .filter(item => !blocked.has(item.productId))
            .map(item => item.id)
        );
        const affected = (itemIds ?? lines.map(item => item.id)).filter(
          id => !validIds.has(id)
        );
        if (affected.length)
          throw new CartConflict(affected, issues, cart.id, itemIds);

        const subtotal = lines.reduce(
          (sum, item) => sum + item.product.priceToman * item.quantity,
          0
        );

        const total = subtotal + shippingPrice;

        // Validate total amount (prevent overflow and unrealistic amounts)
        if (!Number.isFinite(total) || total <= 0 || total > 1000000000) {
          return null;
        }
        // Create order
        const newOrder = await tx.order.create({
          data: {
            userId: user.id,
            addressId: addressId,
            status: 'PENDING',
            totalToman: total,
          },
        });

        // Create shipping record
        await tx.orderShipping.create({
          data: {
            orderId: newOrder.id,
            method: shippingMethod,
            priceToman: shippingPrice,
            status: 'PROCESSING',
          },
        });

        const translations = await tx.productTranslation.findMany({
          where: {
            ...listingTitleTranslations.where,
            productId: { in: lines.map(item => item.productId) },
          },
          select: { ...listingTitleTranslations.select, productId: true },
        });
        // Capture titles and prices while the products are still locked.
        for (const item of lines) {
          await tx.orderItem.create({
            data: {
              orderId: newOrder.id,
              productId: item.productId,
              quantity: item.quantity,
              unitPriceToman: item.product.priceToman,
              ...snapshotListingTitle({
                ...item.product,
                translations: translations.filter(
                  row => row.productId === item.productId
                ),
              }),
              snapshotImageUrl: item.snapshotImageUrl,
            },
          });
        }

        // Roll back the entire order if a concurrent cart edit won the race.
        const changed: string[] = [];
        for (const item of lines) {
          const removed = await tx.cartItem.deleteMany({
            where: { cartId: cart.id, id: item.id, quantity: item.quantity },
          });
          if (!removed.count) changed.push(item.id);
        }
        if (changed.length)
          throw new CartConflict(changed, [], cart.id, itemIds);

        await recordEvent(tx, {
          type: 'ORDER_PLACED',
          actorRole: 'BUYER',
          actorId: user.id,
          orderId: newOrder.id,
          locale,
        });
        return newOrder;
      });

      if (!order) {
        return NextResponse.json(
          { error: 'Invalid order total' },
          { status: 400 }
        );
      }
      return NextResponse.json(order);
    } catch (error) {
      if (error instanceof CartConflict) {
        let revisedCart: CartLine[] | null = [];
        if (error.cartId) {
          try {
            const rows = await prisma.$transaction(
              tx =>
                tx.cartItem.findMany({
                  where: {
                    cartId: error.cartId,
                    id: error.selectedIds
                      ? { in: error.selectedIds }
                      : undefined,
                  },
                  select: cartItemSelect,
                }),
              { isolationLevel: 'RepeatableRead' }
            );
            revisedCart = rows.map(row =>
              cartLine(row, listingLocale(request.url))
            );
          } catch {
            revisedCart = null;
          }
        }
        return NextResponse.json(
          {
            error: error.message,
            itemIds: error.itemIds,
            details: error.details,
            revisedCart,
          },
          { status: 409, headers: { 'Cache-Control': 'private, no-store' } }
        );
      }

      console.error('Error creating order:', error);
      return NextResponse.json(
        { error: 'Failed to create order' },
        { status: 500 }
      );
    }
  })
);
