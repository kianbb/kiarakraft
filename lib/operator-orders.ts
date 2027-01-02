import type { Prisma } from '@prisma/client';
import { prisma } from './prisma';
import { readableHistory } from './fulfillment';
import { latinDigits, displayDigits } from './digits';
import { listingTitleTranslations, translatedTitle } from './listing-title';
import { allowedShippingStatuses, shippingStatuses } from './orderStatus';

export const tabs = [
  'PENDING',
  'PAID',
  'SHIPPED',
  'DELIVERED',
  'RETURNED',
  'CANCELED',
  'ALL',
] as const;
type Tab = (typeof tabs)[number];
export type Params = Record<string, string | string[] | undefined>;
export function listQuery({ q, status, page }: Params) {
  return {
    q: typeof q === 'string' ? q.trim() : '',
    status: tabs.find(tab => tab === status) ?? 'PENDING',
    page:
      typeof page === 'string' && /^[1-9]\d*$/.test(page) ? Number(page) : 1,
  };
}

const statuses = {
  PENDING: ['PENDING'],
  PAID: ['PAID', 'PROCESSING'],
  SHIPPED: ['SHIPPED'],
  DELIVERED: ['DELIVERED'],
  CANCELED: ['CANCELED', 'CANCELLED'],
};

// Legacy orders can have a return on the order itself. Current returns
// preserve the order status and only change the shipment.
const returned: Prisma.OrderWhereInput = {
  OR: [
    { status: 'RETURNED' },
    {
      status: { in: Object.values(statuses).flat() },
      shipping: { is: { status: 'RETURNED' } },
    },
  ],
};
export function tabWhere(tab: Tab): Prisma.OrderWhereInput {
  if (tab === 'ALL') return {};
  if (tab === 'RETURNED') return returned;
  return { status: { in: statuses[tab] }, NOT: returned };
}

export async function countsByTab(
  tx: Prisma.TransactionClient,
  where: Prisma.OrderWhereInput = {}
) {
  const groups = await tx.order.groupBy({
    by: ['status'],
    where: { AND: [where, { NOT: returned }] },
    _count: true,
  });
  const returns = await tx.order.count({ where: { AND: [where, returned] } });
  function count(tab: Tab) {
    if (tab === 'RETURNED') return returns;
    return groups.reduce(
      (sum, row) =>
        sum +
        (tab === 'ALL' || statuses[tab].includes(row.status) ? row._count : 0),
      tab === 'ALL' ? returns : 0
    );
  }
  return Object.fromEntries(tabs.map(tab => [tab, count(tab)])) as Record<
    Tab,
    number
  >;
}

const summary = {
  id: true,
  createdAt: true,
  status: true,
  totalToman: true,
  user: { select: { name: true, email: true } },
  payment: { select: { status: true, gateway: true } },
  shipping: { select: { status: true, history: true } },
} satisfies Prisma.OrderSelect;

function nextStep({
  status,
  payment,
  shipping,
}: Prisma.OrderGetPayload<{ select: typeof summary }>) {
  if (status === 'CANCELED' || status === 'CANCELLED')
    return payment?.status === 'PAID' ? 'moneyHeld' : 'cancelled';
  if (status === 'RETURNED' || shipping?.status === 'RETURNED')
    return 'returned';
  if (status === 'SHIPPED' && !shipping) return 'recordFirst';
  if (
    shipping &&
    !readableHistory(shipping.history ?? {}) &&
    status !== 'PENDING'
  )
    return 'repair';
  if (status === 'DELIVERED') return 'delivered';
  if (status === 'SHIPPED')
    return shipping && ['SHIPPED', 'PROCESSING'].includes(shipping.status)
      ? 'deliver'
      : 'review';
  if (shipping && shipping.status !== 'PROCESSING') return 'review';
  if (status === 'PAID') return 'send';
  if (
    status === 'PENDING' &&
    payment?.gateway === 'OFFLINE' &&
    ['PENDING', 'INITIATED', 'FAILED'].includes(payment.status)
  )
    return 'confirm';
  return 'review';
}

const itemFields = {
  id: true,
  quantity: true,
  snapshotTitle: true,
  snapshotTitleEn: true,
  product: { select: { title: true, translations: listingTitleTranslations } },
} satisfies Prisma.OrderItemSelect;
function title(
  item: Prisma.OrderItemGetPayload<{ select: typeof itemFields }>,
  locale: string
) {
  return (
    (locale === 'en' ? item.snapshotTitleEn : item.snapshotTitle) ??
    translatedTitle(item.product, locale) ??
    item.snapshotTitle ??
    item.product.title
  );
}

async function search(
  tx: Prisma.TransactionClient,
  q: string
): Promise<Prisma.OrderWhereInput> {
  if (!q) return {};
  const latin = latinDigits(q);
  // Older tracking codes can mix all three scripts within one code.
  // Normalize only legacy matches, without rewriting shipment history.
  const legacy = /\d/.test(latin)
    ? await tx.$queryRaw<{ orderId: string }[]>`
    SELECT "orderId" FROM "OrderShipping"
    WHERE "trackingNo" ~ '[۰۱۲۳۴۵۶۷۸۹٠١٢٣٤٥٦٧٨٩]'
      AND strpos(lower(translate("trackingNo",'۰۱۲۳۴۵۶۷۸۹٠١٢٣٤٥٦٧٨٩','01234567890123456789')), lower(${latin})) > 0
  `
    : [];
  const terms = new Set([q, latin, displayDigits(latin, 'fa')]);
  const matches: Prisma.OrderWhereInput[] = [...terms].flatMap(term => {
    const match = {
      contains: term.replace(/[\\%_]/g, '\\$&'),
      mode: 'insensitive' as const,
    };
    return [
      { id: match },
      { user: { name: match } },
      { user: { email: match } },
      { address: { fullName: match } },
      { shipping: { trackingNo: match } },
    ];
  });
  if (legacy.length)
    matches.push({ id: { in: legacy.map(row => row.orderId) } });
  return { OR: matches };
}

export async function readOrders(
  { q, status, page }: ReturnType<typeof listQuery>,
  locale: string
) {
  return prisma.$transaction(
    async tx => {
      const where = await search(tx, q);
      const counts = await countsByTab(tx, where);
      const take = 20;
      const last = Math.max(1, Math.ceil(counts[status] / take));
      const current = Math.min(last, page);
      const rows = await tx.order.findMany({
        where: { AND: [where, tabWhere(status)] },
        take,
        skip: (current - 1) * take,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        select: {
          ...summary,
          address: { select: { city: true } },
          _count: { select: { items: true } },
          items: { take: 2, orderBy: { id: 'asc' }, select: itemFields },
        },
      });
      return {
        counts,
        current,
        last,
        orders: rows.map(row => ({
          ...row,
          next: nextStep(row),
          items: row.items.map(item => ({
            quantity: item.quantity,
            title: title(item, locale),
          })),
        })),
      };
    },
    { isolationLevel: 'RepeatableRead' }
  );
}

function history(value: Prisma.JsonValue) {
  if (
    !value ||
    typeof value !== 'object' ||
    Array.isArray(value) ||
    !Array.isArray(value.events)
  )
    return [];
  return value.events.flatMap(event => {
    if (!event || typeof event !== 'object' || Array.isArray(event)) return [];
    const status = shippingStatuses.find(state => state === event.status);
    if (
      !status ||
      typeof event.timestamp !== 'string' ||
      !Number.isFinite(Date.parse(event.timestamp))
    )
      return [];
    return [
      {
        status,
        timestamp: event.timestamp,
        metadata: event.kind === 'metadata',
        trackingNo:
          typeof event.trackingNo === 'string' ? event.trackingNo : null,
        notes: typeof event.notes === 'string' ? event.notes : null,
      },
    ];
  });
}

export async function readOrder(id: string, locale: string) {
  const order = await prisma.$transaction(
    tx =>
      tx.order.findUnique({
        where: { id },
        select: {
          ...summary,
          address: {
            select: {
              fullName: true,
              phone: true,
              line1: true,
              line2: true,
              city: true,
              province: true,
              country: true,
              postal: true,
            },
          },
          items: {
            orderBy: { id: 'asc' },
            select: {
              ...itemFields,
              unitPriceToman: true,
              snapshotImageUrl: true,
              product: {
                select: {
                  ...itemFields.product.select,
                  seller: { select: { displayName: true } },
                  images: {
                    take: 1,
                    orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }],
                    select: { url: true },
                  },
                },
              },
            },
          },
          payment: {
            select: {
              ...summary.payment.select,
              amountToman: true,
              refId: true,
            },
          },
          shipping: {
            select: {
              id: true,
              status: true,
              method: true,
              trackingNo: true,
              history: true,
              updatedAt: true,
              createdAt: true,
            },
          },
        },
      }),
    { isolationLevel: 'RepeatableRead' }
  );
  if (!order) return null;
  const { shipping } = order;
  return {
    ...order,
    createdAt: order.createdAt.toISOString(),
    next: nextStep(order),
    items: order.items.map(item => ({
      id: item.id,
      title: title(item, locale),
      quantity: item.quantity,
      price: item.unitPriceToman,
      maker: item.product.seller.displayName,
      image: item.snapshotImageUrl ?? item.product.images[0]?.url,
    })),
    shipping: shipping && {
      ...shipping,
      createdAt: shipping.createdAt.toISOString(),
      updatedAt: shipping.updatedAt.toISOString(),
      historyReadable: readableHistory(shipping.history ?? {}),
      history: history(shipping.history),
      allowed: allowedShippingStatuses(order.status, shipping.status),
    },
  };
}

export type OperatorOrder = NonNullable<Awaited<ReturnType<typeof readOrder>>>;
