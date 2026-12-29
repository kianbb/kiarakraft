import { z } from 'zod';

// At six decimal places per million tokens, even one token is an integer
// number of trillionths of a dollar.
const unitsPerUsd = 1_000_000_000_000;
const ratePrecision = 1_000_000;

const rate = z
  .number()
  .nonnegative()
  .refine(value => {
    const scaled = Math.round(value * ratePrecision);
    return Number.isSafeInteger(scaled) && scaled / ratePrecision === value;
  });

export const priceSchema = z.strictObject({
  inputUsdPerMillion: rate,
  outputUsdPerMillion: rate,
  source: z.url({ protocol: /^https$/ }),
  checkedOn: z.iso.date(),
});

export type Price = z.infer<typeof priceSchema>;

export function costUnits(
  inputTokens: number,
  outputTokens: number,
  price: Price
): bigint {
  return (
    BigInt(inputTokens) *
      BigInt(Math.round(price.inputUsdPerMillion * ratePrecision)) +
    BigInt(outputTokens) *
      BigInt(Math.round(price.outputUsdPerMillion * ratePrecision))
  );
}

export function toUsd(units: bigint): number {
  return Number(units) / unitsPerUsd;
}

function parseBudget(usd: string): bigint {
  if (!/^\d+(?:\.\d{1,12})?$/.test(usd)) {
    throw new Error(
      '--max-usd must be a decimal USD amount with up to 12 decimal places.'
    );
  }
  const [dollars, fraction = ''] = usd.split('.');
  const units =
    BigInt(dollars) * BigInt(unitsPerUsd) + BigInt(fraction.padEnd(12, '0'));
  if (units > BigInt(Number.MAX_SAFE_INTEGER)) {
    throw new Error('--max-usd is too large.');
  }
  return units;
}

export class Budget {
  readonly limit: bigint;
  spent = BigInt(0);

  constructor(usd: string) {
    this.limit = parseBudget(usd);
  }

  reserve(maximum: bigint): boolean {
    if (this.spent + maximum > this.limit) return false;
    this.spent += maximum;
    return true;
  }

  settle(reserved: bigint, actual: bigint): void {
    this.spent += actual - reserved;
  }
}
