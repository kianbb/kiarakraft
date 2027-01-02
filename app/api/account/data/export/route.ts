import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { db } from '@/lib/db';
import {
  buyerShippingSelect,
  orderReceiptSelect,
  toBuyerShipping,
} from '@/lib/order-read';
import { sellerSelfProfileSelect } from '@/lib/seller-profile-read';
import { readWishlist } from '@/lib/wishlist';
import { isPublicProduct } from '@/lib/public-product';

const listing = {
  select: {
    title: true,
    slug: true,
    active: true,
    isTest: true,
    eligibilityStatus: true,
    seller: { select: { verified: true } },
  },
} as const;

// Keep recorded order fields even when the current listing is no longer public.
function publicName(
  product: Parameters<typeof isPublicProduct>[0] & {
    title: string;
    slug: string;
  }
) {
  return isPublicProduct(product)
    ? { title: product.title, slug: product.slug }
    : undefined;
}

/**
 * Export user data for privacy compliance (GDPR Article 20)
 */
export async function GET() {
  try {
    const session = await auth();

    if (!session?.user?.id) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const [
      user,
      addresses,
      orders,
      reviews,
      wishlist,
      returns,
      events,
      sellerProfile,
    ] = await Promise.all([
      // Basic user info
      db.user.findUnique({
        where: { id: session.user.id },
        select: {
          id: true,
          name: true,
          email: true,
          role: true,
          createdAt: true,
          updatedAt: true,
        },
      }),

      // User addresses
      db.address.findMany({
        where: { userId: session.user.id },
      }),

      // Order history
      db.order.findMany({
        where: { userId: session.user.id },
        select: {
          ...orderReceiptSelect,
          items: {
            include: {
              product: listing,
            },
          },
          shipping: { select: buyerShippingSelect },
        },
      }),

      // Reviews written
      db.review.findMany({
        where: { userId: session.user.id },
        include: {
          product: listing,
        },
      }),

      // Wishlist items
      readWishlist(db, session.user.id),

      // Return requests
      db.returnRequest.findMany({
        where: { userId: session.user.id },
        include: {
          order: {
            select: { id: true },
          },
          orderItem: {
            include: {
              product: listing,
            },
          },
        },
      }),

      db.event.findMany({
        where: { actorId: session.user.id },
        select: {
          type: true,
          occurredAt: true,
          locale: true,
          productId: true,
          orderId: true,
        },
        orderBy: { occurredAt: 'asc' },
      }),

      // Seller profile (if applicable)
      session.user.role === 'SELLER'
        ? db.sellerProfile.findUnique({
            where: { userId: session.user.id },
            select: {
              ...sellerSelfProfileSelect,
              listingDrafts: {
                select: {
                  id: true,
                  productId: true,
                  name: true,
                  description: true,
                  photos: true,
                  content: true,
                  model: true,
                  promptVersion: true,
                  createdAt: true,
                  savedAt: true,
                  outcomes: true,
                },
                orderBy: { createdAt: 'asc' },
              },
              products: {
                select: {
                  id: true,
                  title: true,
                  slug: true,
                  priceToman: true,
                  attributes: { select: { key: true, value: true } },
                  stock: true,
                  active: true,
                  createdAt: true,
                },
              },
            },
          })
        : null,
    ]);

    if (!user) {
      return NextResponse.json({ error: 'User not found' }, { status: 404 });
    }

    const exportData = {
      exportInfo: {
        exportedAt: new Date().toISOString(),
        exportedBy: user.email,
        dataScope:
          'Account details, addresses, orders, reviews, wishlist, returns, events attributed to your account and seller information where applicable',
        retentionNotice:
          'This data may be retained according to our privacy policy',
      },
      personalInfo: user,
      events,
      addresses: addresses || [],
      orderHistory: {
        orders: orders.map(({ shipping, items, ...receipt }) => ({
          ...receipt,
          items: items.map(({ product, ...line }) => ({
            ...line,
            product: publicName(product),
          })),
          shipping: toBuyerShipping(shipping),
        })),
        totalOrders: orders?.length || 0,
        totalSpent:
          orders?.reduce((sum, order) => sum + order.totalToman, 0) || 0,
      },
      reviews: {
        reviews: reviews.map(({ product, ...review }) => ({
          ...review,
          product: publicName(product),
        })),
        totalReviews: reviews?.length || 0,
      },
      wishlist: {
        items: wishlist.map(item => {
          if (item.unavailable) return item;
          const { product, ...saved } = item;
          return {
            ...saved,
            product: { title: product.title, slug: product.slug },
          };
        }),
        totalItems: wishlist.length,
      },
      returns: {
        requests: returns.map(({ orderItem, ...request }) => ({
          ...request,
          orderItem: { ...orderItem, product: publicName(orderItem.product) },
        })),
        totalRequests: returns?.length || 0,
      },
      ...(sellerProfile && {
        sellerData: {
          profile: sellerProfile,
          totalProducts: sellerProfile.products?.length || 0,
        },
      }),
    };

    // Set headers for file download
    const headers = {
      'Content-Type': 'application/json',
      'Content-Disposition': `attachment; filename="kiarakraft-data-export-${Date.now()}.json"`,
      'Cache-Control': 'no-cache, no-store, must-revalidate',
    };

    return new NextResponse(JSON.stringify(exportData, null, 2), { headers });
  } catch (error) {
    console.error('❌ Data export failed:', error);
    return NextResponse.json(
      { error: 'Failed to export user data' },
      { status: 500 }
    );
  }
}
