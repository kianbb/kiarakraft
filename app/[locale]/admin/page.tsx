import Link from 'next/link';
import { getTranslations } from 'next-intl/server';
import { purchasePage } from '@/components/checkout/PurchaseSummary';
import { requireOperator } from '@/lib/operator';
import { waitingWork } from '@/lib/operator-work';

export default async function Dashboard({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  await requireOperator(locale);
  const [work, t] = await Promise.all([
    waitingWork(),
    getTranslations('admin'),
  ]);
  const number = new Intl.NumberFormat(locale);
  const relative = new Intl.RelativeTimeFormat(locale);
  function age(minutes: number) {
    if (!minutes) return t('justNow');
    if (minutes < 60) return relative.format(-minutes, 'minute');
    if (minutes < 1440)
      return relative.format(-Math.floor(minutes / 60), 'hour');
    return relative.format(-Math.floor(minutes / 1440), 'day');
  }
  return (
    <div className={purchasePage}>
      <h1 className="mb-6 text-section font-extrabold">{t('dashboard')}</h1>
      <ol role="list" className="divide-y rounded-panel border bg-card">
        {work.map(({ label, path, count, minutes }) => (
          <li key={label}>
            <Link
              prefetch={false}
              href={`/${locale}/admin/${path}`}
              className={`flex flex-wrap items-baseline gap-x-4 gap-y-1 rounded-panel p-4 hover:bg-muted sm:p-6 ${count === 0 ? 'text-muted-foreground' : ''}`}
            >
              <span
                className={`min-w-0 grow basis-48 underline underline-offset-4 ${count ? 'font-bold text-primary' : ''}`}
              >
                {t(label)}
              </span>
              {count === undefined ? (
                <span className="text-warning">{t('countFailed')}</span>
              ) : (
                <>
                  {minutes !== null && (
                    <span className="text-caption text-muted-foreground">
                      {t('oldest', { age: age(minutes) })}
                    </span>
                  )}
                  <strong className="text-intro">{number.format(count)}</strong>
                </>
              )}
            </Link>
          </li>
        ))}
      </ol>
    </div>
  );
}
