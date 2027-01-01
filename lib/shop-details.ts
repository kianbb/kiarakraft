import { z } from 'zod';
import { latinDigits } from './digits';
import { shopWebsiteUrl } from './shop-website';

export const shopLimits = {
  shopName: 100,
  displayName: 100,
  bio: 500,
  city: 100,
  province: 100,
  website: 2048,
  handle: 30,
  name: 100,
  phone: 32,
  address: 1000,
};

const text = (max: number) =>
  z
    .string()
    .max(max)
    .trim()
    .refine(value => !value.includes('\0'));
const optionalText = (max: number) =>
  text(max)
    .nullable()
    .transform(value => value || null);

// Only submitted fields are checked. Existing shops can have longer values.
export const shopChanges = z
  .object({
    avatarUrl: z.string().nullable(),
    bannerUrl: z.string().nullable(),
    shopName: text(shopLimits.shopName).min(1),
    displayName: text(shopLimits.displayName).min(1),
    bio: optionalText(shopLimits.bio),
    city: optionalText(shopLimits.city),
    province: optionalText(shopLimits.province),
    website: optionalText(shopLimits.website).refine(
      value => !value || !!shopWebsiteUrl(value)
    ),
    handle: text(shopLimits.handle)
      .min(3)
      .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
    name: text(shopLimits.name).min(1),
    phone: optionalText(shopLimits.phone)
      .transform(value => value && latinDigits(value))
      .refine(
        value => !value || (/^\+?[\d ().-]+$/.test(value) && /\d/.test(value))
      ),
    address: optionalText(shopLimits.address),
  })
  .partial();

export type ShopField = keyof typeof shopChanges.shape;
export type ShopValues = Record<ShopField, string>;
export const shopFields = Object.keys(shopChanges.shape) as ShopField[];

export function shopValues(user: {
  name: string | null;
  sellerProfile: Record<Exclude<ShopField, 'name'>, string | null>;
}): ShopValues {
  return Object.fromEntries(
    shopFields.map(field => [
      field,
      (field === 'name' ? user.name : user.sellerProfile[field]) ?? '',
    ])
  ) as ShopValues;
}
