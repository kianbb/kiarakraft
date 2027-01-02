import { createTranslator } from 'next-intl';
import { formatPrice } from '@/lib/utils';
import en from '@/locales/en.json';
import fa from '@/locales/fa.json';

export default function OrderReceiptEmail({
  orderId,
  totalToman,
  orderUrl,
  locale,
}: {
  orderId: string;
  totalToman: number;
  orderUrl: string;
  locale: 'fa' | 'en';
}) {
  const messages = locale === 'fa' ? fa : en;
  const t = createTranslator({ locale, messages, namespace: 'order' });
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
          <h1>{t('success')}</h1>
          <p>
            {t('orderNumber')} <strong dir="ltr">{orderId}</strong>
          </p>
          <p>
            {t('total')} <strong>{formatPrice(totalToman, locale)}</strong>
          </p>
          <p>{t('paymentDetailsAfterSignIn')}</p>
          <a
            href={orderUrl}
            style={{
              display: 'inline-block',
              backgroundColor: '#1f2937',
              color: '#ffffff',
              borderRadius: 8,
              padding: '10px 20px',
              textDecoration: 'none',
            }}
          >
            {t('viewOrder')}
          </a>
        </div>
      </body>
    </html>
  );
}
