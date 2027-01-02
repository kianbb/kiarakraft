'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useLocale, useTranslations } from 'next-intl';

export function WorkMenu() {
  const root = '/' + useLocale() + '/admin';
  const current = usePathname().split('/')[3] || 'home';
  const t = useTranslations('admin');
  return (
    <nav
      aria-label={t('menu')}
      className="mx-auto flex max-w-page flex-wrap gap-x-4 border-b px-gutter py-2 text-reading wrap-anywhere"
    >
      {(
        [
          'home',
          'orders',
          'returns',
          'moderation',
          'sellers',
          'reviews',
        ] as const
      ).map(page => (
        <Link
          key={page}
          prefetch={false}
          href={page === 'home' ? root : root + '/' + page}
          aria-current={current === page ? 'page' : undefined}
          className="inline-flex min-h-control max-w-full items-center font-semibold text-primary hover:underline aria-[current=page]:font-extrabold aria-[current=page]:underline aria-[current=page]:decoration-2 aria-[current=page]:underline-offset-4"
        >
          {t(page)}
        </Link>
      ))}
    </nav>
  );
}
