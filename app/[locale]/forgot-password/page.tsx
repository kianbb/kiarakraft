import { getTranslations } from 'next-intl/server';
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

export default function ForgotPasswordPage() {
  return <RecoveryForm />;
}
