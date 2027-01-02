import { notFound, redirect } from 'next/navigation';
import { requireOperator } from '@/lib/operator';
import type { Params } from '@/lib/operator-orders';
import { isQueue, readWork, workQuery } from '@/lib/operator-work';
import { WorkView, ReadFailure } from '../WorkView';

export default async function QueuePage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string; queue: string }>;
  searchParams: Promise<Params>;
}) {
  const { locale, queue } = await params;
  await requireOperator(locale);
  if (!isQueue(queue)) notFound();
  const query = workQuery(queue, await searchParams);
  const result = await readWork(query, locale).catch(() => null);
  if (!result) return <ReadFailure />;
  if (result.current !== query.page) {
    const search = new URLSearchParams({ status: query.status });
    if (query.q) search.set('q', query.q);
    if (result.current > 1) search.set('page', String(result.current));
    redirect(`/${locale}/admin/${queue}?${search}`);
  }
  return <WorkView key={JSON.stringify(query)} initial={result} />;
}
