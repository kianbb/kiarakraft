import { isStagingDeployment } from '@/lib/deployment-policy';
import { getTranslations } from 'next-intl/server';
import { redirect } from 'next/navigation';
import Link from 'next/link';
import { CircleAlert, CircleCheck } from 'lucide-react';
import {
  purchasePage,
  summaryPanel,
} from '@/components/checkout/PurchaseSummary';
import { SameUser } from '@/components/SameUser';
import { TransferPanel } from '@/components/order/TransferPanel';
import { pendingTransfer } from '@/lib/payments/methods';
import { OrderCode } from '@/components/order/OrderMeta';
import { Button } from '@/components/ui/button';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/db';
import { orderIdSchema } from '@/lib/validation';

const failureMessages = {
  verification_failed: 'paymentVerificationFailed',
  payment_not_found: 'paymentNotFound',
  callback_error: 'paymentCallbackError',
  invalid_parameters: 'paymentConfirmationUnavailable',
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
      userId: true,
      status: true,
      totalToman: true,
      payment: { select: { status: true, gateway: true, amountToman: true } },
    },
  });
}

export default async function renderOrderResult({
  locale,
  orderId,
  reason,
  placed = false,
}: {
  locale: string;
  orderId?: string | string[];
  reason?: string | string[];
  placed?: boolean;
}) {
  const order = await readOrder(orderId);
  const receipt = order
    ? `/${locale}/account/orders/${encodeURIComponent(order.id)}`
    : null;
  const pending = placed && order && pendingTransfer(order);

  // A bookmarked result can outlive the payment state it originally described.
  const settled =
    order?.payment?.status === 'PAID' || order?.payment?.status === 'REFUNDED';
  if (receipt && (settled || (placed && !pending))) redirect(receipt);

  const t = await getTranslations({ locale, namespace: 'order' });
  const Icon = pending ? CircleCheck : CircleAlert;
  const message = placed
    ? 'paymentNotFound'
    : typeof reason === 'string' && Object.hasOwn(failureMessages, reason)
      ? failureMessages[reason as keyof typeof failureMessages]
      : 'paymentConfirmationUnavailable';

  const result = (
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
          {(!pending || !isStagingDeployment()) && (
            <p className="text-muted-foreground">
              {pending ? t('paymentPendingManual') : t(message)}
            </p>
          )}
          {!pending && isStagingDeployment() && (
            <p className="font-semibold text-warning">{t('previewPayment')}</p>
          )}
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
          </div>
        )}

        {pending && <TransferPanel order={order} locale={locale} t={t} />}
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
  return order ? <SameUser userId={order.userId}>{result}</SameUser> : result;
}
