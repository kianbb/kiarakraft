import Image from 'next/image';
import {
  InfoPage,
  infoLink,
  pageMetadata,
  pageText,
  type PageProps,
} from '@/components/InfoPage';
import credits from './credits.json';

export const generateMetadata = pageMetadata('credits');

export default async function CreditsPage(props: PageProps) {
  const { t } = await pageText(props, 'credits');
  return (
    <InfoPage title={t('title')} intro={t('description')}>
      {Object.entries(credits).map(([file, photo]) => (
        <figure
          key={file}
          className="flex flex-wrap items-start gap-4 border-t pt-6"
        >
          <Image
            src={`/samples/${file}`}
            alt=""
            width={112}
            height={112}
            className="size-28 rounded-panel object-cover"
          />
          <figcaption className="min-w-0 flex-1 basis-56 space-y-1">
            <h2 className="font-bold">
              <bdi lang="en">{photo.title}</bdi>
            </h2>
            <p>
              {t('author')} <bdi lang="en">{photo.author}</bdi>
            </p>
            <p>
              {t('licence')}{' '}
              <a href={photo.licenceUrl} className={infoLink}>
                <bdi lang="en">{photo.licence}</bdi>
              </a>
            </p>
            <p>
              {t('cropped')}{' '}
              <a className={infoLink} href={photo.pageUrl}>
                {t('source')}
              </a>
            </p>
          </figcaption>
        </figure>
      ))}
    </InfoPage>
  );
}
