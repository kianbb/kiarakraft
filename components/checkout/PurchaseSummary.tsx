import Image from 'next/image';
import { ImageOff } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { formatPrice } from '@/lib/utils';

export const purchasePage =
  'mx-auto min-h-screen max-w-page px-gutter py-7 text-reading wrap-anywhere lg:py-10';

export const purchaseGrid =
  'grid items-start gap-8 lg:grid-cols-[minmax(0,1.65fr)_minmax(0,1fr)] lg:gap-11';
export const summaryPanel =
  'min-w-0 space-y-5 rounded-panel bg-muted p-4 sm:p-6';

export const shippingLabels = {
  STANDARD: 'standardShipping',
  EXPRESS: 'expressShipping',
  PICKUP: 'pickup',
} as const;

export function Thumbnail({
  src,
  small,
  alt = '',
}: {
  src?: string | null;
  small?: boolean;
  alt?: string;
}) {
  return (
    <span
      className={`relative grid shrink-0 place-items-center overflow-hidden rounded-control bg-secondary text-muted-foreground ${small ? 'size-14' : 'size-20 sm:size-28'}`}
    >
      {src ? (
        <Image
          src={src}
          fill
          sizes={small ? '112px' : '224px'}
          alt={alt}
          className="object-cover"
        />
      ) : (
        <ImageOff aria-hidden="true" className="size-5" />
      )}
    </span>
  );
}

export function Totals({
  subtotal,
  shipping,
  showShippingAmount = false,
}: {
  subtotal: number;
  shipping?: number | null;
  showShippingAmount?: boolean;
}) {
  const locale = useLocale();
  const t = useTranslations('checkout');
  const cart = useTranslations('cart');
  return (
    <dl className="space-y-3">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
        <dt>{t('subtotal')}</dt>
        <dd className="font-bold">{formatPrice(subtotal, locale)}</dd>
      </div>
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 text-caption text-muted-foreground">
        <dt>{t('shipping')}</dt>
        <dd>
          {shipping === undefined
            ? cart('calculateAtCheckout')
            : shipping === null
              ? t('notChosen')
              : shipping === 0 && !showShippingAmount
                ? t('free')
                : formatPrice(shipping, locale)}
        </dd>
      </div>
      {shipping != null && (
        <div className="flex flex-wrap items-baseline justify-between gap-x-3 border-t pt-3 text-intro font-bold">
          <dt>{t('total')}</dt>
          <dd>{formatPrice(subtotal + shipping, locale)}</dd>
        </div>
      )}
    </dl>
  );
}
