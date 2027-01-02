import { notFound, redirect } from 'next/navigation';
import { setRequestLocale } from 'next-intl/server';
import { chooseLocale } from '@/i18n/request';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/db';
import { displayDigits } from '@/lib/digits';
import { returnIneligibility, reviewWindow } from '@/lib/return-eligibility';
import {
  buyerOrderListingSelect,
  buyerShippingSelect,
  toBuyerOrderListing,
  toBuyerShipping,
} from '@/lib/order-read';

async function readOrder(id: string, userId: string, locale: string) {
  const order = await prisma.$transaction(
    tx =>
      tx.order.findFirst({
        where: { id, userId },
        select: {
          id: true,
          status: true,
          createdAt: true,
          updatedAt: true,
          totalToman: true,
          items: {
            orderBy: { id: 'asc' },
            select: {
              id: true,
              productId: true,
              unitPriceToman: true,
              quantity: true,
              snapshotTitle: true,
              snapshotTitleEn: true,
              snapshotImageUrl: true,
              product: {
                select: {
                  ...buyerOrderListingSelect,
                  reviews: {
                    where: { userId },
                    select: {
                      status: true,
                      rating: true,
                      title: true,
                      body: true,
                    },
                  },
                },
              },
              returnRequest: {
                select: { userId: true, status: true, reason: true },
              },
            },
          },
          payment: {
            select: {
              status: true,
              gateway: true,
              amountToman: true,
              updatedAt: true,
            },
          },
          shipping: { select: buyerShippingSelect },
          address: {
            select: {
              fullName: true,
              phone: true,
              line1: true,
              line2: true,
              city: true,
              province: true,
              postal: true,
              country: true,
            },
          },
        },
      }),
    { isolationLevel: 'RepeatableRead' }
  );
  if (!order) return null;
  const now = Date.now();
  const returnBlock = returnIneligibility(order, now);
  const reviews = reviewWindow(order, now);
  const items = order.items.map(item => {
    const listing = toBuyerOrderListing(item, locale);
    return {
      id: item.id,
      productId: item.productId,
      quantity: item.quantity,
      unitPriceToman: item.unitPriceToman,
      product: listing,
      title: displayDigits(listing.title, locale),
      image: listing.images[0]?.url,
      returnRequest:
        item.returnRequest?.userId === userId
          ? {
              status: item.returnRequest.status,
              reason: item.returnRequest.reason,
            }
          : null,
      returnable: returnBlock === null && !item.returnRequest,
      review: item.product.reviews[0],
    };
  });
  // Multiple lines for the same product share a single buyer review.
  const products = [
    ...new Map(items.map(item => [item.productId, item])).values(),
  ];
  return {
    ...order,
    items,
    products,
    shipping: toBuyerShipping(order.shipping),
    returnIneligibility: returnBlock,
    returnable: items.filter(item => item.returnable),
    reviews,
    canReview: reviews.state === 'open' && products.some(item => !item.review),
  };
}

export type OrderPageProps = {
  params: Promise<{ locale: string; id: string }>;
};

export async function buyerOrder(
  params: OrderPageProps['params'],
  action?: 'return' | 'review'
) {
  const { locale: requestedLocale, id } = await params;
  const locale = chooseLocale(requestedLocale);
  setRequestLocale(locale);
  const userId = (await auth())?.user?.id;
  const ordersPath = `/${locale}/account/orders`;
  const receiptPath = `${ordersPath}/${encodeURIComponent(id)}`;
  const callback = action ? `${receiptPath}/${action}` : receiptPath;
  if (!userId)
    redirect(
      `/${locale}/auth/login?callbackUrl=${encodeURIComponent(callback)}`
    );

  const order = await readOrder(id, userId, locale);
  if (!order) notFound();

  return { order, locale, userId, ordersPath, receiptPath };
}
