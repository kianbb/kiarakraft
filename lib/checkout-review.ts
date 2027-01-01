import type { Address } from '@/types/database';
import type { ShippingMethod } from './shipping';

export type DeliveryAddress = Pick<
  Address,
  | 'id'
  | 'fullName'
  | 'phone'
  | 'country'
  | 'province'
  | 'city'
  | 'line1'
  | 'line2'
  | 'postal'
>;

// Project only the fields shown to the buyer. Keep the entire selection under
// reviewed so a server requiring top-level addressId and shippingMethod rejects it.
export function checkoutRequest(
  items: readonly {
    id: string;
    quantity: number;
    product: { priceToman: number };
  }[],
  address: DeliveryAddress,
  shippingMethod: ShippingMethod,
  shippingPriceToman: number
) {
  const { id, fullName, phone, country, province, city, line1, line2, postal } =
    address;
  return {
    reviewed: {
      lines: items.map(({ id, quantity, product }) => ({
        id,
        quantity,
        unitPriceToman: product.priceToman,
      })),
      address: {
        id,
        fullName,
        phone,
        country,
        province,
        city,
        line1,
        line2: line2 ?? null,
        postal: postal ?? null,
      },
      shippingMethod,
      shippingPriceToman,
    },
  };
}
