import { getTranslations } from 'next-intl/server';
import { redirect } from 'next/navigation';
import Link from 'next/link';
import { CircleAlert, CircleCheck } from 'lucide-react';
import {
  purchasePage,
  summaryPanel,
} from '@/components/checkout/PurchaseSummary';
import { OrderCode } from '@/components/order/OrderMeta';
import { Button } from '@/components/ui/button';
import { chooseLocale } from '@/i18n/request';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/db';
import { orderIdSchema } from '@/lib/validation';

const failureMessages = {
  verification_failed: 'paymentVerificationFailed',
  payment_not_found: 'paymentNotFound',
  callback_error: 'paymentCallbackError',
  invalid_parameters: 'paymentConfirmationUnavailable',
  manual: 'paymentNotFound',
} as const;

async function readOrder(candidate: unknown) {
  const id = orderIdSchema.safeParse(candidate);
  if (!id.success) return null;
  const userId = (await auth())?.user?.id;
  if (!userId) return null;
  return prisma.order.findFirst({
    where: { id: id.data, userId },
    select: {
      id: true,
      status: true,
      payment: { select: { status: true, gateway: true } },
    },
  });
}

export default async function OrderResultPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{
    orderId?: string | string[];
    reason?: string | string[];
  }>;
}) {
  const [{ locale: requestedLocale }, { orderId, reason }] = await Promise.all([
    params,
    searchParams,
  ]);
  const locale = chooseLocale(requestedLocale);
  const order = await readOrder(orderId);
  const receipt = order
    ? `/${locale}/account/orders/${encodeURIComponent(order.id)}`
    : null;
  const manual = reason === 'manual';
  const awaitingPayment =
    order?.payment?.status === 'PENDING' ||
    order?.payment?.status === 'INITIATED';
  const pending =
    manual &&
    awaitingPayment &&
    // Staff confirm only offline payments; a gateway confirms its own.
    order.payment?.gateway === 'OFFLINE' &&
    order.status !== 'CANCELED' &&
    order.status !== 'CANCELLED';

  // A bookmarked result can outlive the payment state it originally described.
  const settled =
    order?.payment?.status === 'PAID' || order?.payment?.status === 'REFUNDED';
  if (receipt && (settled || (manual && !pending))) redirect(receipt);

  const t = await getTranslations({ locale, namespace: 'order' });
  const Icon = pending ? CircleCheck : CircleAlert;
  const message =
    typeof reason === 'string' && Object.hasOwn(failureMessages, reason)
      ? failureMessages[reason as keyof typeof failureMessages]
      : 'paymentConfirmationUnavailable';

  return (
    <div className={purchasePage}>
      <div className="mx-auto max-w-xl space-y-6">
        <div className="space-y-3">
          <div
            className={`grid size-12 place-items-center rounded-full ${pending ? 'bg-success-surface text-success' : 'bg-destructive/10 text-destructive'}`}
          >
            <Icon aria-hidden="true" className="size-7" />
          </div>
          <h1 className="text-section font-extrabold">
            {pending ? t('success') : t('paymentFailed')}
          </h1>
          <p className="text-muted-foreground">
            {pending ? t('paymentPendingManual') : t(message)}
          </p>
        </div>

        {order && (
          <div className={summaryPanel}>
            <dl>
              <dt className="text-caption text-muted-foreground">
                {t('orderNumber')}
              </dt>
              <dd className="font-semibold">
                <OrderCode value={order.id} />
              </dd>
            </dl>
            {pending && <p>{t('offlinePaymentInstructions')}</p>}
          </div>
        )}

        <div className="flex flex-wrap gap-3">
          <Button asChild className="max-w-full text-center">
            <Link href={receipt ?? `/${locale}/cart`}>
              {receipt ? t('viewOrder') : t('backToCart')}
            </Link>
          </Button>
          {pending && (
            <Button
              asChild
              variant="outline"
              className="max-w-full text-center"
            >
              <Link href={`/${locale}/explore`}>{t('continueShopping')}</Link>
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}
