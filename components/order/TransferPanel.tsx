import { isStagingDeployment } from '@/lib/deployment-policy';
import { pendingTransfer, type TransferOrder } from '@/lib/payments/methods';
import { transferAccount } from '@/lib/payments/transfer';
import { formatPrice } from '@/lib/utils';
import { CopyButton } from './CopyButton';
import { TransferGuard } from './TransferGuard';

export function TransferPanel({
  order,
  locale,
  t,
}: {
  order: TransferOrder & { id: string };
  locale: string;
  t: (key: string) => string;
}) {
  if (isStagingDeployment())
    return (
      <p className="rounded-panel bg-warning-surface p-4 font-semibold text-warning">
        {t('previewPayment')}
      </p>
    );
  if (!pendingTransfer(order)) return null;
  const account = transferAccount();
  return (
    <TransferGuard orderId={order.id}>
      <section
        aria-labelledby="transfer-heading"
        className="min-w-0 space-y-4 rounded-panel border border-primary p-4 wrap-anywhere sm:p-6"
      >
        <h2 id="transfer-heading" className="text-intro font-bold">
          {t('transferHeading')}
        </h2>
        <div className="@container space-y-4">
          <p className="flex flex-wrap items-baseline justify-between gap-x-3">
            {t('transferAmount')}{' '}
            <strong className="text-intro">
              {formatPrice(order.totalToman, locale)}
            </strong>
          </p>
          {account ? (
            <>
              <dl className="grid gap-x-8 gap-y-3 @2xl:grid-cols-2">
                {(['holder', 'bank', 'card', 'iban'] as const).map(key => {
                  const value = account[key];
                  if (!value) return null;
                  const number = key === 'card' || key === 'iban';
                  return (
                    <div key={key} className="space-y-1">
                      <dt className="text-caption text-muted-foreground">
                        {t(key)}
                      </dt>
                      <dd className="flex flex-wrap items-center gap-x-4 gap-y-2">
                        <bdi
                          dir={number ? 'ltr' : 'auto'}
                          className={
                            number
                              ? 'font-mono select-all wrap-anywhere'
                              : 'font-semibold'
                          }
                        >
                          {value}
                        </bdi>
                        {number && (
                          <CopyButton
                            value={value}
                            label={t(key === 'card' ? 'copyCard' : 'copyIban')}
                            copied={t('copied')}
                            copyFailed={t('copyFailed')}
                          />
                        )}
                      </dd>
                    </div>
                  );
                })}
              </dl>
              <p className="border-t pt-3 font-semibold">
                {t('offlinePaymentInstructions')}
              </p>
            </>
          ) : (
            <p className="rounded-control bg-warning-surface p-3 text-warning">
              {t('waitForAccount')}
            </p>
          )}
        </div>
      </section>
    </TransferGuard>
  );
}
