import Link from 'next/link';
import {
  InfoPage,
  infoLink,
  pageMetadata,
  pageText,
  type PageProps,
} from '@/components/InfoPage';

export const generateMetadata = pageMetadata('about');

export default async function AboutPage(props: PageProps) {
  const { locale, t } = await pageText(props, 'about');
  return (
    <InfoPage
      title={t('title')}
      intro={t('subtitle')}
      sections={['explore', 'sell'].map(id => ({
        id,
        title: t(id + '.title'),
        body: (
          <>
            <p>{t(id + '.text')}</p>
            <Link href={`/${locale}/${id}`} className={infoLink}>
              {t(id + '.link')}
            </Link>
          </>
        ),
      }))}
    />
  );
}
