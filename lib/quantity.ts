import { latinDigits } from './digits';

export function parseQuantity(input: string, min: number, max: number) {
  const digits = latinDigits(input.trim());
  if (!/^\d+$/.test(digits)) return null;

  const quantity = Number(digits);
  return Number.isSafeInteger(quantity) && quantity >= min && quantity <= max
    ? quantity
    : null;
}
