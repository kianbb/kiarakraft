import { notFound } from 'next/navigation';
import { requireOperator } from '@/lib/operator';
import { readMaker } from '@/lib/operator-work';
import { WorkView, ReadFailure } from '../../WorkView';

export default async function MakerPage({
  params,
}: {
  params: Promise<{ locale: string; id: string }>;
}) {
  const { locale, id } = await params;
  await requireOperator(locale);
  const maker = await readMaker(id).catch(() => undefined);
  if (maker === null) notFound();
  if (!maker) return <ReadFailure />;
  return <WorkView key={id} initial={maker} />;
}
