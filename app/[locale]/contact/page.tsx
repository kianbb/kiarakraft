import { publicContact } from '@/lib/public-contact';
import { isStagingDeployment } from '@/lib/deployment-policy';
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
  const { email, phone } = publicContact();
  const staging = isStagingDeployment();
  return (
    <InfoPage
      title={t('title')}
      intro={t(!email || staging ? 'supportOpens' : 'subtitle')}
    >
      {staging ? <p>{t('previewForm')}</p> : email && <ContactForm />}
      {email && (
        <p className="border-t pt-5 text-muted-foreground">
          {t('email')}{' '}
          <a className={infoLink} href={`mailto:${email}`}>
            <bdi>{email}</bdi>
          </a>
        </p>
      )}
      {phone && (
        <p>
          {t('phone')} <bdi dir="ltr">{phone}</bdi>
        </p>
      )}
    </InfoPage>
  );
}
