import { getTranslations } from 'next-intl/server';
import AccessForm from '@/components/auth/AccessForm';

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const t = await getTranslations({
    locale: (await params).locale,
    namespace: 'auth',
  });
  return { title: t('login') };
}

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{
    callbackUrl?: string;
    registered?: string;
    reason?: string;
  }>;
}) {
  const { callbackUrl, registered, reason } = await searchParams;
  return (
    <AccessForm
      mode="login"
      callbackUrl={callbackUrl}
      cartLogin={reason === 'cart'}
      registered={registered === '1'}
    />
  );
}
