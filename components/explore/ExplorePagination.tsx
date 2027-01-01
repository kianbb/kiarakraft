import Link from 'next/link';
import { getTranslations } from 'next-intl/server';
import { exploreHref, type ExploreParams } from '@/lib/explore-params';

export async function ExplorePagination({
  currentPage,
  totalPages,
  filters,
  locale,
}: {
  currentPage: number;
  totalPages: number;
  filters: ExploreParams;
  locale: string;
}) {
  if (totalPages <= 1) return null;

  const t = await getTranslations({ locale, namespace: 'explore.pagination' });
  const format = new Intl.NumberFormat(locale);
  const pages = [1];
  for (
    let page = Math.max(2, currentPage - 2);
    page <= Math.min(totalPages - 1, currentPage + 2);
    page++
  ) {
    pages.push(page);
  }
  pages.push(totalPages);

  return (
    <nav
      aria-label={t('label')}
      className="mt-8 flex flex-wrap items-center justify-center gap-2"
    >
      {pages.map((page, index) => (
        <div key={page} className="flex items-center gap-2">
          {index > 0 && page - pages[index - 1] > 1 && (
            <span aria-hidden="true">…</span>
          )}
          <Link
            href={exploreHref(locale, filters, { page })}
            prefetch={false}
            aria-label={t('page', { page })}
            aria-current={currentPage === page ? 'page' : undefined}
            className="inline-flex min-h-control min-w-control items-center justify-center rounded-control border border-input bg-card px-2 text-caption font-semibold hover:bg-accent aria-[current=page]:border-primary aria-[current=page]:bg-primary aria-[current=page]:text-primary-foreground"
          >
            {format.format(page)}
          </Link>
        </div>
      ))}
    </nav>
  );
}
