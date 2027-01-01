import { notFound, redirect } from 'next/navigation';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import Link from 'next/link';
import {
  ArrowLeft,
  Box,
  CheckCircle,
  CircleX,
  CreditCard,
  Package,
  RotateCcw,
  Truck,
} from 'lucide-react';
import {
  purchaseGrid,
  purchasePage,
  summaryPanel,
  shippingLabels,
  Thumbnail,
  Totals,
} from '@/components/checkout/PurchaseSummary';
import { CopyOrderIdButton } from '@/components/order/CopyOrderIdButton';
import {
  OrderCode,
  OrderDate,
  OrderStatus,
} from '@/components/order/OrderMeta';
import { Badge } from '@/components/ui/badge';
import { SameUser } from '@/components/SameUser';
import { Button } from '@/components/ui/button';
import { chooseLocale } from '@/i18n/request';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/db';
import { displayCountry } from '@/lib/country';
import { displayDigits, latinDigits } from '@/lib/digits';
import {
  buyerOrderListingSelect,
  buyerShippingSelect,
  buyerShippingTimeline,
  toBuyerOrderListing,
  toBuyerShipping,
} from '@/lib/order-read';
import { contentLang } from '@/lib/persian-text';
import { returnIneligibility } from '@/lib/return-eligibility';
import { formatPrice } from '@/lib/utils';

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
            select: {
              id: true,
              productId: true,
              unitPriceToman: true,
              quantity: true,
              snapshotTitle: true,
              snapshotTitleEn: true,
              snapshotImageUrl: true,
              product: { select: buyerOrderListingSelect },
              returnRequest: { select: { status: true } },
            },
          },
          payment: { select: { status: true, updatedAt: true } },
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
  return {
    ...order,
    items: order.items.map(item => ({
      ...item,
      product: toBuyerOrderListing(item, locale),
    })),
    shipping: toBuyerShipping(order.shipping),
    returnIneligibility: returnIneligibility(order),
  };
}

const shippingEvents = [
  { status: 'PROCESSING', label: 'preparingShipment', icon: Box },
  { status: 'SHIPPED', label: 'shipped', icon: Truck },
  { status: 'DELIVERED', label: 'delivered', icon: CheckCircle },
  { status: 'RETURNED', label: 'returned', icon: RotateCcw },
] as const;

function orderTimeline(
  order: NonNullable<Awaited<ReturnType<typeof readOrder>>>
) {
  const timeline = [
    { date: order.createdAt, label: 'orderPlaced', icon: Package },
  ];

  if (order.payment?.status === 'PAID' || order.payment?.status === 'FAILED') {
    timeline.push({
      date: order.payment.updatedAt,
      label:
        order.payment.status === 'PAID' ? 'paymentConfirmed' : 'paymentFailed',
      icon: CreditCard,
    });
  }

  if (order.shipping) {
    const events = buyerShippingTimeline(order.shipping, {
      status: order.status,
      updatedAt: order.updatedAt.toISOString(),
    });
    for (const { status, label, icon } of shippingEvents) {
      const event = events.find(entry => entry.status === status);
      if (event)
        timeline.push({ date: new Date(event.timestamp), label, icon });
    }
  }

  if (order.status === 'CANCELED' || order.status === 'CANCELLED') {
    timeline.push({ date: order.updatedAt, label: 'cancelled', icon: CircleX });
  }
  return timeline.sort((a, b) => a.date.getTime() - b.date.getTime());
}

function LocalizedText({ value, locale }: { value: string; locale: string }) {
  const text = displayDigits(value, locale);
  return <bdi lang={contentLang(text, locale)}>{text}</bdi>;
}

export default async function OrderDetailPage({
  params,
}: {
  params: Promise<{ locale: string; id: string }>;
}) {
  const { locale: requestedLocale, id } = await params;
  const locale = chooseLocale(requestedLocale);
  setRequestLocale(locale);
  const userId = (await auth())?.user?.id;
  const ordersPath = `/${locale}/account/orders`;
  const receiptPath = `${ordersPath}/${encodeURIComponent(id)}`;
  if (!userId)
    redirect(
      `/${locale}/auth/login?callbackUrl=${encodeURIComponent(receiptPath)}`
    );

  const order = await readOrder(id, userId, locale);
  if (!order) notFound();

  const [t, checkout, returns] = await Promise.all([
    getTranslations({ locale, namespace: 'orders' }),
    getTranslations({ locale, namespace: 'checkout' }),
    getTranslations({ locale, namespace: 'returns' }),
  ]);
  const number = new Intl.NumberFormat(locale);
  const { address, shipping, payment } = order;
  const subtotal = order.items.reduce(
    (sum, item) => sum + item.unitPriceToman * item.quantity,
    0
  );
  // Orders from before shipping was recorded can have no separate charge.
  const shippingPrice = shipping?.priceToman ?? 0;
  const reconciled = subtotal + shippingPrice === order.totalToman;
  const canRequestReturn =
    order.returnIneligibility === null &&
    order.items.some(item => !item.returnRequest);
  const trackingNo =
    shipping?.trackingNo ||
    shipping?.history?.events.find(
      event => event.status === 'SHIPPED' && event.trackingNo
    )?.trackingNo;
  const paymentStatus = payment?.status;
  const paymentVariant =
    paymentStatus === 'PAID'
      ? 'success'
      : paymentStatus === 'FAILED'
        ? 'destructive'
        : 'secondary';

  return (
    <SameUser userId={userId}>
      <div className={purchasePage}>
        <header className="mb-7 space-y-4 lg:mb-9">
          <Link
            href={ordersPath}
            className="inline-flex min-h-control max-w-full items-center gap-2 font-semibold text-primary underline underline-offset-4"
          >
            <ArrowLeft
              aria-hidden="true"
              className="size-5 shrink-0 rtl:rotate-180"
            />
            {t('backToOrders')}
          </Link>
          <div className="flex flex-wrap items-baseline justify-between gap-3">
            <h1 className="text-section font-extrabold">{t('orderDetails')}</h1>
            <OrderStatus status={order.status} />
          </div>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <p className="min-w-0 text-muted-foreground">
              {t('orderNumber')}{' '}
              <strong className="font-semibold text-foreground">
                <OrderCode value={order.id} />
              </strong>
            </p>
            <CopyOrderIdButton orderId={order.id} />
          </div>
          <p className="text-caption text-muted-foreground">
            <OrderDate date={order.createdAt} />
          </p>
        </header>

        <div className={purchaseGrid}>
          <div className="min-w-0 space-y-8">
            <section aria-labelledby="order-items">
              <h2 id="order-items" className="mb-3 text-intro font-bold">
                {t('orderItems')}
              </h2>
              <ul role="list" className="divide-y border-y">
                {order.items.map(item => {
                  const title = displayDigits(item.product.title, locale);
                  const titleLang = contentLang(title, locale);
                  const returnStatus = item.returnRequest?.status;
                  const returnKey =
                    returnStatus &&
                    `return${returnStatus[0]}${returnStatus.slice(1).toLowerCase()}`;
                  return (
                    <li
                      key={item.id}
                      className="flex flex-wrap items-start gap-4 py-5"
                    >
                      <Thumbnail
                        src={item.product.images[0]?.url}
                        alt={title}
                      />
                      <div className="min-w-0 grow basis-36 space-y-2">
                        <h3 className="font-bold">
                          {'unavailable' in item.product ? (
                            <bdi lang={titleLang}>{title}</bdi>
                          ) : (
                            <Link
                              href={`/${locale}/product/${item.product.slug}`}
                              className="text-primary underline underline-offset-4"
                            >
                              <bdi lang={titleLang}>{title}</bdi>
                            </Link>
                          )}
                        </h3>
                        {'seller' in item.product && (
                          <p className="text-caption text-muted-foreground">
                            {t('seller')}{' '}
                            <LocalizedText
                              value={item.product.seller.displayName}
                              locale={locale}
                            />
                          </p>
                        )}
                        <dl className="flex flex-wrap gap-x-5 gap-y-2 text-caption">
                          <div>
                            <dt className="text-muted-foreground">
                              {t('quantity')}
                            </dt>
                            <dd>{number.format(item.quantity)}</dd>
                          </div>
                          <div>
                            <dt className="text-muted-foreground">
                              {t('unitPrice')}
                            </dt>
                            <dd>{formatPrice(item.unitPriceToman, locale)}</dd>
                          </div>
                          <div>
                            <dt className="text-muted-foreground">
                              {t('lineTotal')}
                            </dt>
                            <dd className="font-bold">
                              {formatPrice(
                                item.unitPriceToman * item.quantity,
                                locale
                              )}
                            </dd>
                          </div>
                        </dl>
                        {returnKey && (
                          <Badge
                            className="w-fit min-w-0 max-w-full"
                            variant={
                              returnStatus === 'REJECTED'
                                ? 'destructive'
                                : returnStatus === 'APPROVED' ||
                                    returnStatus === 'REFUNDED'
                                  ? 'default'
                                  : 'secondary'
                            }
                          >
                            {t(returnKey)}
                          </Badge>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            </section>

            <section aria-labelledby="order-timeline">
              <h2 id="order-timeline" className="mb-4 text-intro font-bold">
                {t('timeline')}
              </h2>
              <ol role="list" className="space-y-4">
                {orderTimeline(order).map(({ date, label, icon: Icon }) => (
                  <li key={label} className="flex items-start gap-3">
                    <span className="grid size-10 shrink-0 place-items-center rounded-full bg-muted text-primary">
                      <Icon aria-hidden="true" className="size-5" />
                    </span>
                    <div className="min-w-0">
                      <p className="font-semibold">{t(label)}</p>
                      <p className="text-caption text-muted-foreground">
                        <OrderDate date={date} showTime />
                      </p>
                    </div>
                  </li>
                ))}
              </ol>
            </section>
          </div>

          <div className="min-w-0 space-y-6">
            <section aria-labelledby="payment-summary" className={summaryPanel}>
              <h2 id="payment-summary" className="text-intro font-bold">
                {t('paymentSummary')}
              </h2>
              {reconciled ? (
                <Totals
                  subtotal={subtotal}
                  shipping={shippingPrice}
                  showShippingAmount
                />
              ) : (
                <>
                  <dl className="space-y-3">
                    {(
                      [
                        ['subtotal', subtotal],
                        ['shipping', shippingPrice],
                        ['total', order.totalToman],
                      ] as const
                    ).map(([label, amount]) => (
                      <div
                        key={label}
                        className="flex flex-wrap items-baseline justify-between gap-x-3 last:font-bold"
                      >
                        <dt>{checkout(label)}</dt>
                        <dd>{formatPrice(amount, locale)}</dd>
                      </div>
                    ))}
                  </dl>
                  <p className="text-caption text-muted-foreground">
                    {t('breakdownUnavailable')}
                  </p>
                </>
              )}
              <dl className="border-t pt-4">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <dt>{t('paymentStatus')}</dt>
                  <dd className="min-w-0">
                    <Badge variant={paymentVariant} className="max-w-full">
                      {paymentStatus
                        ? t(paymentStatus.toLowerCase())
                        : t('noPaymentRecord')}
                    </Badge>
                  </dd>
                </div>
              </dl>
            </section>

            <section
              aria-labelledby="order-delivery"
              className="min-w-0 space-y-4 rounded-panel border p-4 sm:p-6"
            >
              <h2 id="order-delivery" className="text-intro font-bold">
                {t('shippingInfo')}
              </h2>
              {shipping && (
                <dl className="space-y-2">
                  <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                    <dt className="text-muted-foreground">
                      {checkout('shippingMethod')}
                    </dt>
                    <dd className="font-semibold">
                      {checkout(shippingLabels[shipping.method])}
                    </dd>
                  </div>
                  <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                    <dt className="text-muted-foreground">
                      {checkout('shipping')}
                    </dt>
                    <dd>{formatPrice(shipping.priceToman, locale)}</dd>
                  </div>
                  {trackingNo && (
                    <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                      <dt className="text-muted-foreground">
                        {t('trackingNumber')}
                      </dt>
                      <dd className="min-w-0">
                        <OrderCode value={trackingNo} />
                      </dd>
                    </div>
                  )}
                </dl>
              )}
              {shipping?.method !== 'PICKUP' && (
                <div
                  className={shipping ? 'space-y-1 border-t pt-4' : 'space-y-1'}
                >
                  <h3 className="font-semibold">{t('deliveryAddress')}</h3>
                  <p>
                    <LocalizedText value={address.fullName} locale={locale} />
                  </p>
                  <p>
                    <bdi dir="ltr">
                      {displayDigits(latinDigits(address.phone), locale)}
                    </bdi>
                  </p>
                  <p>
                    <LocalizedText value={address.line1} locale={locale} />
                  </p>
                  {address.line2 && (
                    <p>
                      <LocalizedText value={address.line2} locale={locale} />
                    </p>
                  )}
                  <p>
                    <LocalizedText value={address.city} locale={locale} />
                    {' · '}
                    <LocalizedText value={address.province} locale={locale} />
                    {' · '}
                    <LocalizedText
                      value={displayCountry(address.country, locale)}
                      locale={locale}
                    />
                  </p>
                  {address.postal && (
                    <p>
                      {t('postalCode')}{' '}
                      <bdi dir="ltr">
                        {displayDigits(latinDigits(address.postal), locale)}
                      </bdi>
                    </p>
                  )}
                </div>
              )}
            </section>

            {(canRequestReturn ||
              order.returnIneligibility === 'delivery_unconfirmed' ||
              order.status === 'DELIVERED') && (
              <div className="space-y-3">
                {canRequestReturn && (
                  <Button
                    asChild
                    variant="outline"
                    className="w-full gap-2 text-center"
                  >
                    <Link href={`${receiptPath}/return`}>
                      <RotateCcw
                        aria-hidden="true"
                        className="size-4 shrink-0"
                      />
                      {t('requestReturn')}
                    </Link>
                  </Button>
                )}
                {order.returnIneligibility === 'delivery_unconfirmed' && (
                  <div className="space-y-2 rounded-panel border p-4 text-caption">
                    <p className="text-muted-foreground">
                      {returns('deliveryUnconfirmed')}
                    </p>
                    <Link
                      href={`/${locale}/contact`}
                      className="inline-flex min-h-control items-center text-primary underline"
                    >
                      {returns('contactSupport')}
                    </Link>
                  </div>
                )}
                {order.status === 'DELIVERED' && (
                  <Button asChild className="w-full text-center">
                    <Link href={`${receiptPath}/review`}>
                      {t('leaveReview')}
                    </Link>
                  </Button>
                )}
              </div>
            )}
          </div>
        </div>
      </div>{' '}
    </SameUser>
  );
}
