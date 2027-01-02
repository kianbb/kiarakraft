import { formatPrice } from './utils';

export const SHIPPING_METHODS = ['STANDARD', 'EXPRESS', 'PICKUP'] as const;
export type ShippingMethod = (typeof SHIPPING_METHODS)[number];

const rates = {
  STANDARD: { price: 50000, days: { min: 5, max: 7 } },
  EXPRESS: { price: 120000, days: { min: 2, max: 3 } },
  PICKUP: { price: 0, days: null },
} as const;

export const shippingLabels = {
  STANDARD: 'standardShipping',
  EXPRESS: 'expressShipping',
  PICKUP: 'pickup',
} as const;

// Only quote new orders here. Existing receipts keep the amount actually charged.
export function shippingPriceToman(method: ShippingMethod): number {
  return rates[method].price;
}

export function isPickup(method?: string | null) {
  return method === 'PICKUP';
}

type Translate = (
  key: keyof typeof import('@/locales/en.json').checkout,
  values?: Record<string, number>
) => string;

export function shippingCost(price: number, locale: string, t: Translate) {
  return price === 0 ? t('free') : formatPrice(price, locale);
}

export function shippingOption(
  method: ShippingMethod,
  locale: string,
  t: Translate,
  price = shippingPriceToman(method)
) {
  const { days } = rates[method];
  return {
    label: t(shippingLabels[method]),
    timing: days ? t('workingDays', days) : t('pickupDesc'),
    cost: shippingCost(price, locale, t),
  };
}
