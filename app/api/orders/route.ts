import { readJsonObject } from '@/lib/json-input';
import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { withRateLimit, orderRateLimit } from '@/lib/rateLimit';
import { withCSRF } from '@/lib/csrf';
import { z } from 'zod';
import { SHIPPING_METHODS, SHIPPING_PRICES } from '@/lib/shipping';
import { availableForCheckout } from '@/lib/product-moderation';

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

        const purchasable = cartItems.flatMap((item, index) => {
          const product = currentProducts[index];
          return product && availableForCheckout(product)
            ? [{ item, product }]
            : [];
        });
        const issues = purchasable.length
          ? purchasable
              .filter(({ item, product }) => product.stock < item.quantity)
              .map(({ item, product }) => ({
                productId: item.productId,
                title: product.title,
                requested: item.quantity,
                available: product.stock,
                reason: 'insufficient_stock',
              }))
          : cartItems.map(item => ({
              productId: item.productId,
              title: item.snapshotTitle,
              reason: 'inactive',
            }));
        if (issues.length) {
          throw new Error(JSON.stringify({ type: 'validation', issues }));
        }

        const subtotal = purchasable.reduce(
          (sum, { item, product }) => sum + product.priceToman * item.quantity,
          0
        );

        const total = subtotal + shippingPrice;

        // Validate total amount (prevent overflow and unrealistic amounts)
        if (!Number.isFinite(total) || total <= 0 || total > 1000000000) {
          throw new Error(
            JSON.stringify({
              type: 'invalid_total',
            })
          );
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

        // Create order items with current prices
        for (const { item, product } of purchasable) {
          await tx.orderItem.create({
            data: {
              orderId: newOrder.id,
              productId: item.productId,
              quantity: item.quantity,
              unitPriceToman: product.priceToman,
              snapshotTitle: item.snapshotTitle,
              snapshotImageUrl: item.snapshotImageUrl,
            },
          });
        }

        // Leave unavailable and newly added rows in the cart.
        await tx.cartItem.deleteMany({
          where: {
            cartId: cart.id,
            id: { in: purchasable.map(({ item }) => item.id) },
          },
        });

        return newOrder;
      });

      return NextResponse.json(order);
    } catch (error) {
      // Handle custom validation errors
      if (error instanceof Error && error.message.startsWith('{')) {
        try {
          const errorData = JSON.parse(error.message);
          if (errorData.type === 'validation') {
            return NextResponse.json(
              { error: 'Stock validation failed', details: errorData.issues },
              { status: 409 }
            );
          } else if (errorData.type === 'invalid_total') {
            return NextResponse.json(
              { error: 'Invalid order total' },
              { status: 400 }
            );
          }
        } catch {}
      }

      console.error('Error creating order:', error);
      return NextResponse.json(
        { error: 'Failed to create order' },
        { status: 500 }
      );
    }
  })
);
