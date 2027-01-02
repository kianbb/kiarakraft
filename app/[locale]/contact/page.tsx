import ContactForm from '@/components/contact/ContactForm';
import {
  InfoPage,
  infoLink,
  pageMetadata,
  pageText,
  type PageProps,
} from '@/components/InfoPage';

export const generateMetadata = pageMetadata('contact');

export default async function ContactPage(props: PageProps) {
  const { t } = await pageText(props, 'contact');
  const mail = process.env.CONTACT_RECIPIENT || 'info@kiarakraft.com';
  return (
    <InfoPage title={t('title')} intro={t('subtitle')}>
      <ContactForm />
      <p className="border-t pt-5 text-muted-foreground">
        {t('emailDirectly')}{' '}
        <a className={infoLink} href={`mailto:${mail}`}>
          <bdi>{mail}</bdi>
        </a>
      </p>
    </InfoPage>
  );
}
