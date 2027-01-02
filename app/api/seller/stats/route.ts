import { scheduleDueJobs } from '@/lib/jobs/schedule';
import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import type { SellerStats } from '@/types/database';

export async function GET() {
  try {
    const session = await auth();
    if (session?.user?.role === 'SELLER') scheduleDueJobs();

    if (!session?.user?.email || session.user.role !== 'SELLER') {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const user = await prisma.user.findUnique({
      where: { email: session.user.email },
      select: { sellerProfile: { select: { id: true } } },
    });

    if (!user || !user.sellerProfile) {
      return NextResponse.json({ error: 'User not found' }, { status: 404 });
    }

    const sellerId = user.sellerProfile.id;
    const [totalProducts, reviews, [orders]] = await Promise.all([
      prisma.product.count({ where: { sellerId } }),
      prisma.review.aggregate({
        where: { product: { sellerId }, status: 'APPROVED' },
        _avg: { rating: true },
        _count: true,
      }),
      // Count every order as in the seller list. Capture moves the order to PAID,
      // fulfillment advances it, and cancellation can leave the payment marked PAID.
      prisma.$queryRaw<{ totalOrders: bigint; totalRevenue: bigint }[]>`
        SELECT COUNT(DISTINCT i."orderId") AS "totalOrders",
               COALESCE(SUM(i."unitPriceToman"::bigint * i.quantity) FILTER (
                 WHERE pay.status = 'PAID' AND o.status IN ('PAID', 'SHIPPED', 'DELIVERED')
               ), 0)::bigint AS "totalRevenue"
        FROM "OrderItem" i
        JOIN "Product" p ON p.id = i."productId"
        JOIN "Order" o ON o.id = i."orderId"
        LEFT JOIN "Payment" pay ON pay."orderId" = o.id
        WHERE p."sellerId" = ${sellerId}
      `,
    ]);

    const stats: SellerStats = {
      totalProducts,
      totalOrders: Number(orders.totalOrders),
      totalRevenue: Number(orders.totalRevenue),
      averageRating: reviews._avg.rating,
      reviewCount: reviews._count,
    };
    if (!Number.isSafeInteger(stats.totalRevenue)) {
      throw new Error('Seller revenue exceeds the safe integer range');
    }

    return NextResponse.json(stats, {
      headers: { 'Cache-Control': 'private, no-store' },
    });
  } catch (error) {
    console.error('Error fetching seller stats:', error);
    return NextResponse.json(
      { error: 'Failed to fetch stats' },
      { status: 500 }
    );
  }
}
