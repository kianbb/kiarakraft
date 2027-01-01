import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { auth } from '@/lib/auth';
import {
  isSellerDocumentCollectionEnabled,
  isSellerIdentityCollectionEnabled,
} from '@/lib/deployment-policy';
import SellerOnboardingForm from './onboarding-form';

export default async function SellerOnboardingPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  const session = await auth();
  if (!session?.user) redirect(`/${locale}/auth/login`);
  if (session.user.role !== 'SELLER') redirect(`/${locale}/`);

  if (isSellerIdentityCollectionEnabled())
    return (
      <SellerOnboardingForm
        documentsEnabled={isSellerDocumentCollectionEnabled()}
      />
    );

  const t = await getTranslations({ locale, namespace: 'seller' });
  return (
    <section className="mx-auto max-w-3xl space-y-5 px-gutter py-7 text-reading wrap-anywhere lg:py-10">
      <h1 className="text-section font-extrabold">{t('sellerOnboarding')}</h1>
      <p className="rounded-panel bg-muted p-4 sm:p-6">
        {t('manualVerificationDescription')}
      </p>
      <Link
        href={`/${locale}/seller/profile`}
        className="inline-flex min-h-control max-w-full items-center font-semibold text-primary underline underline-offset-4"
      >
        {t('updateProfile')}
      </Link>
    </section>
  );
}
