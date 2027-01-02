import { createTranslator } from 'next-intl';
import { TransferDetails } from '@/components/order/TransferDetails';
import { recordedTitle } from '@/lib/listing-title';
import { bankTransfer } from '@/lib/payments/methods';
import type { transferAccount } from '@/lib/payments/transfer';
import { shippingOption, type ShippingMethod } from '@/lib/shipping';
import { formatPrice } from '@/lib/utils';
import en from '@/locales/en.json';
import fa from '@/locales/fa.json';

type Receipt = {
  id: string;
  totalToman: number;
  items: {
    snapshotTitle: string | null;
    snapshotTitleEn: string | null;
    quantity: number;
    unitPriceToman: number;
  }[];
  shipping: { method: ShippingMethod; priceToman: number } | null;
};

export default function OrderReceiptEmail({
  order,
  account,
  locale,
}: {
  order: Receipt;
  account: ReturnType<typeof transferAccount>;
  locale: 'fa' | 'en';
}) {
  const messages = locale === 'fa' ? fa : en;
  const t = createTranslator({ locale, messages, namespace: 'order' });
  const checkout = createTranslator({
    locale,
    messages,
    namespace: 'checkout',
  });
  const shipping =
    order.shipping &&
    shippingOption(
      order.shipping.method,
      locale,
      checkout,
      order.shipping.priceToman
    );
  return (
    <html lang={locale} dir={locale === 'fa' ? 'rtl' : 'ltr'}>
      <body
        style={{
          fontFamily: 'Tahoma, Arial, sans-serif',
          lineHeight: 1.7,
          color: '#1f2937',
        }}
      >
        <div style={{ maxWidth: 600, margin: 'auto', padding: 20 }}>
          <strong>کیارا کرفت · Kiara Kraft</strong>
          <h1>{t('success')}</h1>
          <p>
            {t('orderNumber')} <strong dir="ltr">{order.id}</strong>
          </p>
          <h2>{checkout(bankTransfer.label)}</h2>
          <TransferDetails
            account={account}
            totalToman={order.totalToman}
            locale={locale}
            t={t}
          />
          <p>{t('paymentPendingManual')}</p>
          <hr />
          <h2>{checkout('orderSummary')}</h2>
          {order.items.map((item, index) => (
            <p key={index}>
              <bdi>{recordedTitle(item, locale) ?? '—'}</bdi> ×{' '}
              {item.quantity.toLocaleString(locale)}
              {' · '}
              {formatPrice(item.unitPriceToman * item.quantity, locale)}
            </p>
          ))}
          {shipping && (
            <p>
              {shipping.label} · {shipping.cost} · {shipping.timing}
            </p>
          )}
        </div>
      </body>
    </html>
  );
}
