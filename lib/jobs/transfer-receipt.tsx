import { sendEmail } from '@/lib/email';
import OrderReceiptEmail from '@/lib/email-templates/OrderReceiptEmail';
import { pendingTransfer } from '@/lib/payments/methods';
import { prisma } from '@/lib/prisma';
import { isValidFormEmail } from '@/lib/valid-email';
import { JobProviderFailure, type JobResult, type Payload } from './registry';

// A job can run after cancellation or confirmation. Resolve the recipient and
// payment afresh on each attempt. Neither belongs in a persisted job payload.
export async function sendTransferReceipt(
  {
    orderId,
    locale,
  }: Extract<Payload<'NOTIFICATION'>, { event: 'order_transfer' }>,
  jobId: string,
  signal: AbortSignal
): Promise<JobResult> {
  const order = await prisma.order.findUnique({
    where: { id: orderId },
    select: {
      id: true,
      status: true,
      totalToman: true,
      user: { select: { email: true } },
      payment: { select: { gateway: true, status: true, amountToman: true } },
    },
  });
  if (!order) return { note: 'source removed' };
  if (!pendingTransfer(order)) return { note: 'superseded' };
  if (!isValidFormEmail(order.user.email))
    return { note: 'channel unavailable' };
  signal.throwIfAborted();
  const base = process.env.PUBLIC_APP_BASE;
  if (!base || !URL.canParse(base))
    throw new JobProviderFailure('notification');
  const origin = new URL(base);
  if (
    !['https:', 'http:'].includes(origin.protocol) ||
    origin.username ||
    origin.password
  )
    throw new JobProviderFailure('notification');
  const orderUrl = new URL(
    `/${locale}/account/orders/${encodeURIComponent(order.id)}`,
    origin
  );
  const result = await sendEmail({
    to: order.user.email,
    subject:
      locale === 'fa' ? 'سفارش شما در کیارا کرفت' : 'Your Kiara Kraft order',
    idempotencyKey: `notification/${jobId}`,
    react: (
      <OrderReceiptEmail
        orderId={order.id}
        totalToman={order.totalToman}
        orderUrl={orderUrl.href}
        locale={locale}
      />
    ),
  });
  if (!result.success) throw new JobProviderFailure('notification');
  return {};
}
