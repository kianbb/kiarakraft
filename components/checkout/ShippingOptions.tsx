import { SHIPPING_METHODS, shippingOption } from '@/lib/shipping';

export function ShippingOptions({
  locale,
  t,
}: {
  locale: string;
  t: Parameters<typeof shippingOption>[2];
}) {
  return (
    <dl className="divide-y">
      {SHIPPING_METHODS.map(method => {
        const { label, timing, cost } = shippingOption(method, locale, t);
        return (
          <div
            key={method}
            className="grid grid-cols-[1fr_auto] items-baseline gap-x-3 gap-y-1 py-2"
          >
            <dt className="font-semibold">{label}</dt>
            <dd className="font-semibold">{cost}</dd>
            <dd className="col-span-2 text-muted-foreground">{timing}</dd>
          </div>
        );
      })}
    </dl>
  );
}
