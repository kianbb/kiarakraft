'use client';

import { useLocale, useTranslations } from 'next-intl';
import { formatPrice } from '@/lib/utils';
import {
  SHIPPING_METHODS,
  type SHIPPING_PRICES,
  type ShippingMethod,
} from '@/lib/shipping';

export const shippingLabels = {
  STANDARD: 'standardShipping',
  EXPRESS: 'expressShipping',
  PICKUP: 'pickup',
} as const;

const descriptions = {
  STANDARD: 'standardShippingDesc',
  EXPRESS: 'expressShippingDesc',
  PICKUP: 'pickupDesc',
} as const;

export const choiceStyle =
  'flex min-h-control cursor-pointer items-start gap-3 rounded-panel border border-input p-4 hover:border-primary has-checked:border-primary has-checked:bg-muted';

export function ShippingMethodSelector({
  prices,
  selectedMethod,
  onMethodSelect,
}: {
  prices: typeof SHIPPING_PRICES;
  selectedMethod: ShippingMethod | null;
  onMethodSelect: (method: ShippingMethod) => void;
}) {
  const t = useTranslations('checkout');
  const locale = useLocale();

  return (
    <fieldset className="min-w-0 space-y-3">
      <legend className="sr-only">{t('shippingMethod')}</legend>
      {SHIPPING_METHODS.map(method => (
        <label key={method} className={choiceStyle}>
          <input
            type="radio"
            name="shipping"
            className="mt-1 size-5 shrink-0 accent-primary"
            checked={selectedMethod === method}
            value={method}
            onChange={() => onMethodSelect(method)}
          />
          <span className="min-w-0 grow">
            <span className="flex flex-wrap items-baseline justify-between gap-x-3 font-bold">
              <span>{t(shippingLabels[method])}</span>
              <span className="text-primary">
                {prices[method] === 0
                  ? t('free')
                  : formatPrice(prices[method], locale)}
              </span>
            </span>
            <span className="block text-caption text-muted-foreground">
              {t(descriptions[method])}
              {method === 'PICKUP' && ` · ${t('pickupDays')}`}
            </span>
          </span>
        </label>
      ))}
    </fieldset>
  );
}
