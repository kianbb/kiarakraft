'use client';

import { useLocale, useTranslations } from 'next-intl';
import {
  SHIPPING_METHODS,
  shippingOption,
  type ShippingMethod,
} from '@/lib/shipping';
export { shippingLabels } from '@/lib/shipping';

export const choiceStyle =
  'flex min-h-control cursor-pointer items-start gap-3 rounded-panel border border-input p-4 hover:border-primary has-checked:border-primary has-checked:bg-muted';

export function ShippingMethodSelector({
  prices,
  selectedMethod,
  onMethodSelect,
}: {
  prices: Partial<Record<ShippingMethod, number>>;
  selectedMethod: ShippingMethod | null;
  onMethodSelect: (method: ShippingMethod) => void;
}) {
  const t = useTranslations('checkout');
  const locale = useLocale();

  return (
    <fieldset className="min-w-0 space-y-3">
      <legend className="sr-only">{t('shippingMethod')}</legend>
      {SHIPPING_METHODS.map(method => {
        const { label, timing, cost } = shippingOption(
          method,
          locale,
          t,
          prices[method]
        );
        return (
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
                <span>{label}</span>
                <span className="text-primary">{cost}</span>
              </span>
              <span className="block text-caption text-muted-foreground">
                {timing}
              </span>
            </span>
          </label>
        );
      })}
    </fieldset>
  );
}
