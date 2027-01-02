import { sendEmail } from '@/lib/email';
import OrderReceiptEmail from '@/lib/email-templates/OrderReceiptEmail';
import { pendingTransfer } from '@/lib/payments/methods';
import { transferAccount } from '@/lib/payments/transfer';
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
      shipping: { select: { method: true, priceToman: true } },
      items: {
        select: {
          snapshotTitle: true,
          snapshotTitleEn: true,
          quantity: true,
          unitPriceToman: true,
        },
      },
    },
  });
  if (!order) return { note: 'source removed' };
  if (!pendingTransfer(order)) return { note: 'superseded' };
  if (!isValidFormEmail(order.user.email))
    return { note: 'channel unavailable' };
  signal.throwIfAborted();
  const result = await sendEmail({
    to: order.user.email,
    subject:
      locale === 'fa' ? 'سفارش شما در کیارا کرفت' : 'Your Kiara Kraft order',
    idempotencyKey: `notification/${jobId}`,
    react: (
      <OrderReceiptEmail
        order={order}
        account={transferAccount()}
        locale={locale}
      />
    ),
  });
  if (!result.success) throw new JobProviderFailure('notification');
  return {};
}
