import { pendingTransfer, type TransferOrder } from '@/lib/payments/methods';
import { transferAccount } from '@/lib/payments/transfer';
import { CopyButton } from './CopyButton';
import { TransferDetails } from './TransferDetails';

export function TransferPanel({
  order,
  locale,
  t,
}: {
  order: TransferOrder;
  locale: string;
  t: (key: string) => string;
}) {
  if (!pendingTransfer(order)) return null;
  return (
    <section
      aria-labelledby="transfer-heading"
      className="min-w-0 space-y-4 rounded-panel border border-primary p-4 wrap-anywhere sm:p-6"
    >
      <h2 id="transfer-heading" className="text-intro font-bold">
        {t('transferHeading')}
      </h2>
      <TransferDetails
        account={transferAccount()}
        totalToman={order.totalToman}
        locale={locale}
        t={t}
        copy={(value, label) => (
          <CopyButton
            value={value}
            label={label}
            copied={t('copied')}
            copyFailed={t('copyFailed')}
          />
        )}
      />
    </section>
  );
}
