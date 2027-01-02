import { useFormatter, useLocale, useTranslations } from 'next-intl';
import { Badge } from '@/components/ui/badge';
import { latinDigits } from '@/lib/digits';

export function OrderCode({ value }: { value: string }) {
  return (
    <bdi dir="ltr" className="font-mono wrap-anywhere">
      {latinDigits(value)}
    </bdi>
  );
}

export function OrderDate({
  date,
  showTime = false,
}: {
  date: Date;
  showTime?: boolean;
}) {
  const format = useFormatter();
  const locale = useLocale();
  return (
    <time dateTime={date.toISOString()}>
      {format.dateTime(date, {
        dateStyle: 'long',
        timeStyle: showTime ? 'short' : undefined,
        // Same clock in both languages, and the one the return window uses.
        timeZone: 'Asia/Tehran',
        calendar: locale === 'fa' ? 'persian' : 'gregory',
      })}
    </time>
  );
}

export function paymentStatusKey(order: string, payment: string) {
  if (
    (order === 'CANCELED' || order === 'CANCELLED') &&
    ['PENDING', 'INITIATED', 'FAILED'].includes(payment)
  )
    return 'notPaid';
  if (payment === 'PENDING' && order !== 'PENDING') return 'paymentPending';
  return payment.toLowerCase();
}

const orderStatuses = {
  PENDING: 'pending',
  PAID: 'paid',
  PROCESSING: 'processing',
  SHIPPED: 'shipped',
  DELIVERED: 'delivered',
  CANCELED: 'cancelled',
  CANCELLED: 'cancelled',
  RETURNED: 'returned',
} as const;

export function OrderStatus({ status }: { status: string }) {
  const t = useTranslations('orders');
  const key = Object.hasOwn(orderStatuses, status)
    ? orderStatuses[status as keyof typeof orderStatuses]
    : 'unknownStatus';
  const variant =
    key === 'cancelled'
      ? 'destructive'
      : key === 'delivered' || key === 'paid'
        ? 'success'
        : 'secondary';

  return (
    <Badge className="w-fit min-w-0 max-w-full" variant={variant}>
      {t(key)}
    </Badge>
  );
}
