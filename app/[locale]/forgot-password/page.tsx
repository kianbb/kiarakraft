import { getTranslations } from 'next-intl/server';
import { isStagingDeployment } from '@/lib/deployment-policy';
import { AccountPage } from '@/components/auth/AccountForm';
import RecoveryForm from '@/components/auth/RecoveryForm';

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const t = await getTranslations({
    locale: (await params).locale,
    namespace: 'auth',
  });
  return { title: t('forgotPassword') };
}

export default async function ForgotPasswordPage() {
  if (isStagingDeployment()) {
    const t = await getTranslations('auth');
    return (
      <AccountPage title={t('forgotPassword')}>
        <p>{t('previewRecovery')}</p>
      </AccountPage>
    );
  }
  return <RecoveryForm />;
}
