import type { Prisma } from '@prisma/client';
import { displayDigits, latinDigits } from './digits';
import { readableHistory } from './fulfillment';
import { recordedTitle } from './listing-title';
import { sellerOrderSelect, toSellerOrder } from './order-read';
import {
  nextStatusForSeller,
  type OrderStatus,
  type SellerAction,
} from './orderStatus';

type Database = Prisma.TransactionClient;
type Params = Record<string, string | string[] | undefined>;
export const orderFilters = {
  PAID: 'paid',
  SHIPPED: 'shipped',
  DELIVERED: 'delivered',
  PENDING: 'pending',
  PROCESSING: 'processing',
  CANCELED: 'cancelled',
  RETURNED: 'returned',
} as const;

export const productFilters = {
  rejected: ['REJECTED'],
  waiting: ['PENDING', 'REVIEW'],
  approved: ['APPROVED'],
};

export function listQuery(params: Params, filters: object) {
  const { q, status, page } = params;
  return {
    q: typeof q === 'string' ? q.trim() : '',
    status:
      typeof status === 'string' && Object.hasOwn(filters, status)
        ? status
        : '',
    page:
      typeof page === 'string' && /^[1-9]\d*$/.test(page) ? Number(page) : 1,
  };
}

export type ListQuery = ReturnType<typeof listQuery>;

const newest = [{ createdAt: 'desc' }, { id: 'desc' }] as const;
function pagination(count: number, requested: number) {
  const take = 12;
  const last = Math.max(1, Math.ceil(count / take));
  const current = Math.min(last, requested);
  return { current, last, skip: (current - 1) * take, take };
}

// Match pasted order numbers and the localized digits shown in listing names.
// Escape LIKE metacharacters so a literal underscore or percent stays literal.
function searchTerms(q: string) {
  const latin = latinDigits(q);
  return [...new Set([q, latin, displayDigits(latin, 'fa')])].map(value => ({
    contains: value.replace(/[\\%_]/g, '\\$&'),
    mode: 'insensitive' as const,
  }));
}

const productSelect = {
  id: true,
  title: true,
  slug: true,
  active: true,
  isTest: true,
  eligibilityStatus: true,
  eligibilityReasons: true,
  priceToman: true,
  stock: true,
  images: {
    orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }],
    take: 1,
    select: { url: true },
  },
} satisfies Prisma.ProductSelect;

export async function readProducts(
  tx: Database,
  sellerId: string,
  { q, status, page }: ListQuery
) {
  const where: Prisma.ProductWhereInput = {
    sellerId,
    ...(status && {
      eligibilityStatus: {
        in: productFilters[status as keyof typeof productFilters],
      },
    }),
    ...(q && {
      OR: searchTerms(q).flatMap(term => [
        { title: term },
        { description: term },
        {
          translations: {
            some: { OR: [{ title: term }, { description: term }] },
          },
        },
      ]),
    }),
  };
  const { current, last, ...range } = pagination(
    await tx.product.count({ where }),
    page
  );
  const products = await tx.product.findMany({
    where,
    ...range,
    orderBy: [...newest],
    select: productSelect,
  });
  // A filtered miss still needs the search controls if the shop has listings.
  const emptyShop =
    products.length === 0 &&
    (!(q || status) ||
      !(await tx.product.findFirst({
        where: { sellerId },
        select: { id: true },
      })));
  return { products, current, last, emptyShop };
}

// Support records a return on the shipment and leaves the order state alone.
export function shownStatus(order: {
  status: string;
  shipping: { status: string } | null;
}) {
  return order.shipping?.status === 'RETURNED' ? 'RETURNED' : order.status;
}

type Line = { quantity: number; unitPriceToman: number };
function subtotal(items: Line[]) {
  return items.reduce(
    (sum, item) => sum + item.quantity * item.unitPriceToman,
    0
  );
}

export async function readOrders(
  tx: Database,
  sellerId: string,
  { q, status, page }: ListQuery,
  locale: string
) {
  const own = { product: { sellerId } };
  const returned = { shipping: { is: { status: 'RETURNED' } } };
  const where: Prisma.OrderWhereInput = {
    items: { some: own },
    ...(status === 'RETURNED'
      ? { AND: { OR: [{ status }, returned] } }
      : status && {
          status:
            status === 'CANCELED' ? { in: ['CANCELED', 'CANCELLED'] } : status,
          NOT: returned,
        }),
    ...(q && {
      OR: searchTerms(q).flatMap(term => [
        { id: term },
        {
          items: {
            some: {
              ...own,
              OR: [
                { snapshotTitle: term },
                { snapshotTitleEn: term },
                { product: { title: term } },
              ],
            },
          },
        },
      ]),
    }),
  };
  const { current, last, ...range } = pagination(
    await tx.order.count({ where }),
    page
  );
  const rows = await tx.order.findMany({
    where,
    ...range,
    orderBy: [...newest],
    select: {
      ...sellerOrderSelect,
      _count: { select: { items: true } },
      shipping: { select: { status: true, method: true, history: true } },
      items: {
        where: own,
        orderBy: { id: 'asc' },
        select: {
          ...sellerOrderSelect.items.select,
          snapshotTitle: true,
          snapshotTitleEn: true,
          snapshotImageUrl: true,
        },
      },
    },
  });
  const orders = rows.map(row => {
    // Compare the full count to the scoped rows without loading another maker’s items.
    const mixed = row._count.items !== row.items.length;
    const actions: SellerAction[] = ['mark_shipped', 'mark_delivered'];
    const { shipping } = row;
    const action =
      !shipping ||
      (['PROCESSING', 'SHIPPED'].includes(shipping.status) &&
        readableHistory(shipping.history ?? {}))
        ? actions.find(action =>
            nextStatusForSeller(row.status as OrderStatus, action, !mixed)
          )
        : undefined;
    return {
      ...toSellerOrder(row),
      status: shownStatus(row),
      method: shipping?.method,
      mixed,
      action,
      subtotal: subtotal(row.items),
      items: row.items.map(item => ({
        id: item.id,
        title: recordedTitle(item, locale) ?? item.product.title,
        image: item.snapshotImageUrl ?? item.product.images[0]?.url,
        quantity: item.quantity,
        price: item.unitPriceToman,
      })),
    };
  });
  return { orders, current, last };
}

export async function readDashboard(tx: Database, sellerId: string) {
  const groups = await tx.product.groupBy({
    by: ['eligibilityStatus'],
    where: { sellerId },
    _count: true,
  });
  const countProducts = (states?: string[]) =>
    groups.reduce(
      (count, group) =>
        !states || states.includes(group.eligibilityStatus)
          ? count + group._count
          : count,
      0
    );
  const reviews = await tx.review.aggregate({
    where: { product: { sellerId }, status: 'APPROVED' },
    _avg: { rating: true },
    _count: true,
  });
  // Match /api/seller/stats: count every order, but only count captured,
  // uncancelled sales at the seller's saved line prices, excluding delivery.
  const [sales] = await tx.$queryRaw<
    { orders: bigint; paid: bigint; income: bigint }[]
  >`
    SELECT COUNT(DISTINCT i."orderId") AS orders,
           COUNT(DISTINCT i."orderId") FILTER (WHERE o.status = 'PAID') AS paid,
           COALESCE(SUM(i."unitPriceToman"::bigint * i.quantity) FILTER (
             WHERE pay.status = 'PAID' AND o.status IN ('PAID', 'SHIPPED', 'DELIVERED')
           ), 0)::bigint AS income
    FROM "OrderItem" i
    JOIN "Product" p ON p.id = i."productId"
    JOIN "Order" o ON o.id = i."orderId"
    LEFT JOIN "Payment" pay ON pay."orderId" = o.id
    WHERE p."sellerId" = ${sellerId}
  `;
  const income = Number(sales.income);
  if (!Number.isSafeInteger(income)) throw new Error('Unsafe income amount');

  const own = { product: { sellerId } };
  const orders = await tx.order.findMany({
    where: { items: { some: own } },
    orderBy: [...newest],
    take: 5,
    select: {
      id: true,
      createdAt: true,
      status: true,
      shipping: { select: { status: true } },
      items: { where: own, select: { quantity: true, unitPriceToman: true } },
    },
  });
  const products = await tx.product.findMany({
    where: { sellerId },
    orderBy: [...newest],
    take: 5,
    select: productSelect,
  });
  return {
    paid: Number(sales.paid),
    rejected: countProducts(productFilters.rejected),
    waiting: countProducts(productFilters.waiting),
    totalProducts: countProducts(),
    totalOrders: Number(sales.orders),
    income,
    rating: reviews._avg.rating,
    reviewCount: reviews._count,
    orders: orders.map(({ items, ...order }) => ({
      ...order,
      subtotal: subtotal(items),
    })),
    products,
  };
}
