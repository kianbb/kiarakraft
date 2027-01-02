import { isPickup } from '@/lib/shipping';
import { useLocale, useTranslations } from 'next-intl';
import {
  shippingLabels,
  Thumbnail,
} from '@/components/checkout/PurchaseSummary';
import {
  OrderCode,
  OrderDate,
  OrderStatus,
} from '@/components/order/OrderMeta';
import { displayDigits, latinDigits } from '@/lib/digits';
import { contentLang } from '@/lib/persian-text';
import { listQuery, orderFilters, readOrders } from '@/lib/seller-read';
import { formatPrice } from '@/lib/utils';
import { SellerList } from '../list';
import { readSellerPage, type SellerPageProps } from '../read-page';
import { ActionButton } from '../seller-actions';

type Order = Awaited<ReturnType<typeof readOrders>>['orders'][number];

function Text({ value }: { value: string }) {
  const locale = useLocale();
  return (
    <bdi lang={contentLang(value, locale)}>{displayDigits(value, locale)}</bdi>
  );
}

function OrderCard({ order }: { order: Order }) {
  const locale = useLocale();
  const t = useTranslations('orders');
  const seller = useTranslations('seller');
  const number = new Intl.NumberFormat(locale);
  const checkout = useTranslations('checkout');
  const { address, method } = order;
  const pickup = isPickup(method);
  return (
    <article className="space-y-4 rounded-panel border bg-card p-4 sm:p-6">
      <header className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h2 className="font-bold">
            {t('orderNumber')} <OrderCode value={order.id} />
          </h2>
          <p className="text-caption text-muted-foreground">
            <OrderDate date={order.createdAt} />
          </p>
        </div>
        <OrderStatus status={order.status} />
      </header>
      <div className="flex flex-wrap items-start gap-5">
        <div className="min-w-0 grow basis-96">
          <ul role="list" className="divide-y border-y">
            {order.items.map(item => (
              <li
                key={item.id}
                className="flex flex-wrap items-start gap-3 py-4"
              >
                <Thumbnail src={item.image} small />
                <div className="min-w-0 grow basis-36 space-y-2">
                  <h3 className="font-bold">
                    <Text value={item.title} />
                  </h3>
                  <dl className="flex flex-wrap gap-x-5 gap-y-2 text-caption">
                    <div>
                      <dt className="text-muted-foreground">{t('quantity')}</dt>
                      <dd>{number.format(item.quantity)}</dd>
                    </div>
                    <div>
                      <dt className="text-muted-foreground">
                        {t('unitPrice')}
                      </dt>
                      <dd>{formatPrice(item.price, locale)}</dd>
                    </div>
                    <div>
                      <dt className="text-muted-foreground">
                        {t('lineTotal')}
                      </dt>
                      <dd className="font-bold">
                        {formatPrice(item.price * item.quantity, locale)}
                      </dd>
                    </div>
                  </dl>
                </div>
              </li>
            ))}
          </ul>
          <dl className="mt-3 flex flex-wrap items-baseline justify-between gap-2">
            <dt>{seller('ownSubtotal')}</dt>
            <dd className="font-bold">{formatPrice(order.subtotal, locale)}</dd>
          </dl>
          {method && (
            <dl className="mt-2 flex flex-wrap items-baseline justify-between gap-2">
              <dt>{seller('deliveryMethod')}</dt>
              <dd className="font-bold">{checkout(shippingLabels[method])}</dd>
            </dl>
          )}
        </div>
        {address && (
          <div className="min-w-0 grow basis-64 space-y-1 rounded-panel bg-muted p-4">
            <h3 className="font-semibold">
              {t(pickup ? 'buyer' : 'deliveryAddress')}
            </h3>
            <p>
              <Text value={address.fullName} />
            </p>
            <p>
              <bdi dir="ltr">
                {displayDigits(latinDigits(address.phone), locale)}
              </bdi>
            </p>
            {!pickup && 'line1' in address && (
              <>
                <p>
                  <Text value={address.line1} />
                </p>
                {address.line2 && (
                  <p>
                    <Text value={address.line2} />
                  </p>
                )}
                <p>
                  <Text value={address.city} /> ·{' '}
                  <Text value={address.province} />
                </p>
                {address.postal && (
                  <p>
                    {t('postalCode')}{' '}
                    <bdi dir="ltr">
                      {displayDigits(latinDigits(address.postal), locale)}
                    </bdi>
                  </p>
                )}
              </>
            )}
          </div>
        )}
      </div>
      {order.mixed ? (
        <p className="text-muted-foreground">{seller('supportDelivery')}</p>
      ) : order.action ? (
        <ActionButton action={order.action} id={order.id} pickup={pickup} />
      ) : (
        (order.status === 'PAID' || order.status === 'SHIPPED') && (
          <p className="text-warning">{seller('supportReview')}</p>
        )
      )}
    </article>
  );
}

export default async function SellerOrdersPage({
  params,
  searchParams,
}: SellerPageProps) {
  const query = listQuery(await searchParams, orderFilters);
  const { userId, data } = await readSellerPage(
    params,
    '/orders',
    (tx, id, locale) => readOrders(tx, id, query, locale)
  );
  return (
    <SellerList
      userId={userId}
      section="orders"
      query={query}
      result={data?.result ?? null}
    >
      {data && data.result.orders.length > 0 && (
        <ul role="list" className="space-y-5">
          {data.result.orders.map(order => (
            <li key={order.id}>
              <OrderCard order={order} />
            </li>
          ))}
        </ul>
      )}
    </SellerList>
  );
}
