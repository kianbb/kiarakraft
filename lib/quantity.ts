export function normalizeDigits(input: string) {
  return input
    .replace(/[۰-۹]/g, digit => String(digit.charCodeAt(0) - 0x06f0))
    .replace(/[٠-٩]/g, digit => String(digit.charCodeAt(0) - 0x0660));
}

export function parseQuantity(input: string, min: number, max: number) {
  const digits = normalizeDigits(input.trim());
  if (!/^\d+$/.test(digits)) return null;

  const quantity = Number(digits);
  return Number.isSafeInteger(quantity) && quantity >= min && quantity <= max
    ? quantity
    : null;
}
