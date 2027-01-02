'use client';

import { useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import {
  purchaseGrid,
  summaryPanel,
  shippingLabels,
  Thumbnail,
} from '@/components/checkout/PurchaseSummary';
import {
  OrderDate,
  OrderStatus,
  paymentStatusKey,
} from '@/components/order/OrderMeta';
import { displayCountry } from '@/lib/country';
import { displayDigits, displayOrderNumber, latinDigits } from '@/lib/digits';
import type { OperatorOrder } from '@/lib/operator-orders';
import { contentLang } from '@/lib/persian-text';
import { formatPrice } from '@/lib/utils';
import { OrderActions } from './OrderActions';

function Text({ value }: { value: string }) {
  const locale = useLocale();
  return (
    <bdi lang={contentLang(value, locale)}>{displayDigits(value, locale)}</bdi>
  );
}

export function OrderDetails({ initial }: { initial: OperatorOrder }) {
  const [order, setOrder] = useState(initial);
  const { address, user, payment, shipping } = order;
  const locale = useLocale();
  const t = useTranslations('operatorOrders');
  const orders = useTranslations('orders');
  const checkout = useTranslations('checkout');
  const number = new Intl.NumberFormat(locale);
  const heading = 'text-intro font-bold';
  return (
    <div className="space-y-6">
      <header className="space-y-2">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h1 className="min-w-0 text-section font-extrabold">
            {orders('orderDetails')}
          </h1>
          <OrderStatus status={order.status} />
        </div>
        <p>
          {orders('orderNumber')}{' '}
          <bdi dir="ltr" className="font-semibold">
            {displayOrderNumber(order.id, locale)}
          </bdi>
        </p>
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <p className="text-caption text-muted-foreground">
            <OrderDate date={new Date(order.createdAt)} showTime />
          </p>
          <strong>
            {orders('total')} {formatPrice(order.totalToman, locale)}
          </strong>
        </div>
      </header>
      <OrderActions order={order} onRead={setOrder} />
      <div className={purchaseGrid}>
        <div className="min-w-0 space-y-7">
          <section>
            <h2 className={heading}>{orders('orderItems')}</h2>
            <ul role="list" className="mt-3 divide-y border-y">
              {order.items.map(item => (
                <li key={item.id} className="flex flex-wrap gap-3 py-4">
                  <Thumbnail small src={item.image} />
                  <div className="min-w-0 grow basis-36 space-y-1">
                    <h3 className="font-bold">
                      <Text value={item.title} />
                    </h3>
                    <p className="text-caption text-muted-foreground">
                      {orders('seller')} · <Text value={item.maker} />
                    </p>
                    <p>
                      {number.format(item.quantity)} ×{' '}
                      {formatPrice(item.price, locale)}
                    </p>
                  </div>
                </li>
              ))}
            </ul>
          </section>
          <section className="space-y-3">
            <h2 className={heading}>{orders('shippingInfo')}</h2>
            {!shipping ? (
              <p>{t('noShipment')}</p>
            ) : (
              <>
                <div className="flex flex-wrap items-center gap-2">
                  <span>{checkout(shippingLabels[shipping.method])}</span>
                  <OrderStatus status={shipping.status} />
                </div>
                <p>
                  {orders('trackingNumber')} ·{' '}
                  {shipping.trackingNo ? (
                    <Text value={shipping.trackingNo} />
                  ) : (
                    '—'
                  )}
                </p>
                <h3 className="font-semibold">{t('history')}</h3>
                {!shipping.historyReadable ? (
                  <p className="font-semibold text-warning">
                    {t(order.next === 'repair' ? 'noHistory' : 'repair')}
                  </p>
                ) : (
                  <ol role="list" className="space-y-4 border-s-2 ps-4">
                    <li>
                      {t('created')}
                      <p className="text-caption text-muted-foreground">
                        <OrderDate
                          date={new Date(shipping.createdAt)}
                          showTime
                        />
                      </p>
                    </li>
                    {shipping.history.map((event, i) => (
                      <li key={i} className="space-y-1">
                        {event.metadata ? (
                          t('edited')
                        ) : (
                          <OrderStatus status={event.status} />
                        )}
                        <p className="text-caption text-muted-foreground">
                          <OrderDate
                            date={new Date(event.timestamp)}
                            showTime
                          />
                        </p>
                        {event.trackingNo && (
                          <p>
                            <Text value={event.trackingNo} />
                          </p>
                        )}
                        {event.notes && (
                          <p className="whitespace-pre-wrap">
                            <Text value={event.notes} />
                          </p>
                        )}
                      </li>
                    ))}
                  </ol>
                )}
              </>
            )}
          </section>
        </div>
        <div className={summaryPanel}>
          <section className="space-y-2">
            <h2 className={heading}>{orders('buyer')}</h2>
            {user.name && (
              <p>
                <Text value={user.name} />
              </p>
            )}
            <p>
              <bdi dir="ltr">{user.email}</bdi>
            </p>
            <h3 className="font-bold">{orders('deliveryAddress')}</h3>
            <p>
              <Text value={address.fullName} />
            </p>
            <p>
              <bdi dir="ltr">
                {displayDigits(latinDigits(address.phone), locale)}
              </bdi>
            </p>
            <p>
              <Text
                value={[
                  address.line1,
                  address.line2,
                  address.city,
                  address.province,
                  displayCountry(address.country, locale),
                ]
                  .filter(Boolean)
                  .join(' · ')}
              />
            </p>
            {address.postal && (
              <p>
                {orders('postalCode')}{' '}
                <bdi dir="ltr">
                  {displayDigits(latinDigits(address.postal), locale)}
                </bdi>
              </p>
            )}
          </section>
          <section className="space-y-2 border-t pt-5">
            <h2 className={heading}>{orders('paymentSummary')}</h2>
            {!payment ? (
              <p>{orders('noPaymentRecord')}</p>
            ) : (
              <>
                <p>{formatPrice(payment.amountToman, locale)}</p>
                <p>{t(payment.gateway)}</p>
                <p>
                  {orders('paymentStatus')} ·{' '}
                  {process.env.NEXT_PUBLIC_KK_STAGING === 'true' &&
                  payment.status === 'PAID'
                    ? t('previewPaid')
                    : orders(
                        payment.status === 'REFUNDED'
                          ? 'unknownStatus'
                          : paymentStatusKey(order.status, payment.status)
                      )}
                </p>
                <p>
                  {t('reference')} ·{' '}
                  {payment.refId ? <Text value={payment.refId} /> : '—'}
                </p>
              </>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
