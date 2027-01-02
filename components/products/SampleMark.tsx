import { useTranslations } from 'next-intl';

export function SampleMark() {
  const t = useTranslations('product');
  if (process.env.NEXT_PUBLIC_KK_STAGING !== 'true') return null;
  return (
    <span className="inline-block w-fit rounded-control bg-warning-surface px-2 py-0.5 text-caption font-bold text-warning">
      {t('sample')}
    </span>
  );
}
