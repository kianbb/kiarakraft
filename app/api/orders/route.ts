import type { DeliveryAddress } from '@/lib/checkout-review';
import { readJsonObject } from '@/lib/json-input';
import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { recordEvent } from '@/lib/events';
import { withRateLimit, orderRateLimit } from '@/lib/rateLimit';
import { withCSRF } from '@/lib/csrf';
import { z } from 'zod';
import { SHIPPING_METHODS, shippingPriceToman } from '@/lib/shipping';
import { cartItemSelect, cartLine, type CartLine } from '@/lib/cart';
import {
  listingLocale,
  listingTitleTranslations,
  snapshotListingTitle,
} from '@/lib/listing-title';
import {
  collectPreflightIssues,
  type PreflightIssue,
} from '@/lib/orderPreflight';

class CartConflict extends Error {
  constructor(
    readonly itemIds: string[],
    readonly details: PreflightIssue[] = [],
    readonly cartId?: string,
    readonly selectedIds?: string[],
    readonly delivery: {
      revisedAddress?: DeliveryAddress | null;
      shippingPriceToman?: number;
    } = {}
  ) {
    super(
      Object.keys(delivery).length
        ? 'Order review changed'
        : 'Stock validation failed'
    );
  }
}

// Match the database integer bounds. A listing may have a zero price.
const itemId = z
  .string()
  .min(1)
  .max(100)
  .regex(/^[a-zA-Z0-9_-]+$/);
const reviewedLine = z.strictObject({
  id: itemId,
  quantity: z.int32().positive(),
  unitPriceToman: z.int32().nonnegative(),
});
const addressSchema = z.strictObject({
  id: z.string().min(1).max(50),
  fullName: z.string(),
  phone: z.string(),
  country: z.string(),
  province: z.string(),
  city: z.string(),
  line1: z.string(),
  line2: z.string().nullable(),
  postal: z.string().nullable(),
});
const reviewedSchema = z.strictObject({
  reviewed: z.strictObject({
    lines: z
      .array(reviewedLine)
      .min(1)
      .max(50)
      .refine(
        lines => new Set(lines.map(line => line.id)).size === lines.length
      ),
    address: addressSchema,
    shippingMethod: z.enum(SHIPPING_METHODS),
    shippingPriceToman: z.int32().nonnegative(),
  }),
});
const legacySchema = z.object({
  addressId: z.string().max(50),
  shippingMethod: z.enum(SHIPPING_METHODS),
  itemIds: z
    .array(itemId)
    .min(1)
    .max(50)
    .refine(ids => new Set(ids).size === ids.length)
    .optional(),
  // Never downgrade an obsolete or malformed review to a full-cart order.
  paymentMethod: z.never().optional(),
  reviewedLines: z.never().optional(),
  lines: z.never().optional(),
  address: z.never().optional(),
  shippingPriceToman: z.never().optional(),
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
      const validation =
        'reviewed' in body
          ? reviewedSchema.safeParse(body)
          : legacySchema.safeParse(body);

      if (!validation.success) {
        return NextResponse.json(
          { error: 'Invalid order data', details: validation.error.issues },
          { status: 400 }
        );
      }

      const data = validation.data;
      const { review, addressId, shippingMethod, itemIds } =
        'reviewed' in data
          ? {
              review: data.reviewed,
              addressId: data.reviewed.address.id,
              shippingMethod: data.reviewed.shippingMethod,
              itemIds: data.reviewed.lines.map(line => line.id),
            }
          : { ...data, review: undefined };
      const reviewed =
        review && new Map(review.lines.map(line => [line.id, line]));
      const locale = listingLocale(request.url);
      const shippingPrice = shippingPriceToman(shippingMethod);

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

      const order = await prisma.$transaction(async tx => {
        // Take the destination lock before any product lock. The address PUT
        // must see the committed order if it waits for this transaction.
        const [current] = await tx.$queryRaw<DeliveryAddress[]>`
          SELECT id, "fullName", phone, country, province, city, line1, line2, postal
          FROM "Address" WHERE id = ${addressId} AND "userId" = ${user.id}
          FOR SHARE
        `;
        const delivery: CartConflict['delivery'] = {};
        if (review) {
          if (
            !current ||
            Object.entries(review.address).some(
              ([key, value]) => current[key as keyof DeliveryAddress] !== value
            )
          ) {
            delivery.revisedAddress = current ?? null;
          }
          if (review.shippingPriceToman !== shippingPrice)
            delivery.shippingPriceToman = shippingPrice;
        } else if (!current) {
          return { error: 'Invalid address' };
        }

        if (!cart || cart.items.length === 0) {
          if (itemIds)
            throw new CartConflict(itemIds, [], undefined, itemIds, delivery);
          return { error: 'Cart is empty' };
        }
        const cartItems = cart.items;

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
                seller: { verified: boolean };
                title: string;
              }>
            >`
              SELECT p.id, p."priceToman", p.stock, p.active, p."isTest", p."eligibilityStatus", p.title,
                     json_build_object('verified', s.verified) AS seller
              FROM "Product" p JOIN "SellerProfile" s ON s.id = p."sellerId"
              WHERE p.id = ${item.productId}
              FOR UPDATE OF p FOR SHARE OF s
            `;

            return products[0];
          })
        );

        // A cart writer may have committed while we waited for the product
        // locks. Only use quantities read under those locks for a review.
        const selected = reviewed
          ? await tx.cartItem.findMany({
              where: {
                cartId: cart.id,
                id: { in: cartItems.map(item => item.id) },
              },
              orderBy: { productId: 'asc' },
            })
          : cartItems;
        const products = new Map(
          currentProducts.filter(Boolean).map(product => [product.id, product])
        );
        const lines = selected.flatMap(item => {
          const product = products.get(item.productId);
          return product ? [{ ...item, product }] : [];
        });
        // A legacy request selects the whole cart. Every selected line
        // must pass preflight before any part of the order is written.
        const issues = collectPreflightIssues(lines, locale);
        const blocked = new Set(issues.map(issue => issue.productId));
        const validIds = new Set(
          lines
            .filter(item => {
              if (blocked.has(item.productId)) return false;
              if (!reviewed) return true;
              const expected = reviewed.get(item.id);
              return (
                expected?.quantity === item.quantity &&
                expected.unitPriceToman === item.product.priceToman
              );
            })
            .map(item => item.id)
        );
        const affected = (itemIds ?? cartItems.map(item => item.id)).filter(
          id => !validIds.has(id)
        );
        if (affected.length || Object.keys(delivery).length)
          throw new CartConflict(affected, issues, cart.id, itemIds, delivery);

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
      if ('error' in order) return NextResponse.json(order, { status: 400 });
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
            ...error.delivery,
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
