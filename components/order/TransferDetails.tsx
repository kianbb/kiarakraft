import type { ReactNode } from 'react';
import type { transferAccount } from '@/lib/payments/transfer';
import { formatPrice } from '@/lib/utils';

// The email and both buyer pages share the same fields and fallback.
export function TransferDetails({
  account,
  totalToman,
  locale,
  t,
  copy,
}: {
  account: ReturnType<typeof transferAccount>;
  totalToman: number;
  locale: string;
  t: (key: keyof typeof import('@/locales/en.json').order) => string;
  copy?: (value: string, label: string) => ReactNode;
}) {
  return (
    <div className="@container space-y-4">
      <p className="flex flex-wrap items-baseline justify-between gap-x-3">
        {t('transferAmount')}{' '}
        <strong className="text-intro">
          {formatPrice(totalToman, locale)}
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
                    {number &&
                      copy?.(
                        value,
                        t(key === 'card' ? 'copyCard' : 'copyIban')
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
  );
}
