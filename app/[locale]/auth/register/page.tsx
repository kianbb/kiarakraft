import { getTranslations } from 'next-intl/server';
import { registrationMode } from '@/lib/invites';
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
  return { title: t('register') };
}

export default async function RegisterPage({
  searchParams,
}: {
  searchParams: Promise<{ callbackUrl?: string; role?: string }>;
}) {
  const { callbackUrl, role } = await searchParams;
  return (
    <AccessForm
      mode="register"
      registration={registrationMode()}
      callbackUrl={callbackUrl}
      seller={role === 'seller'}
    />
  );
}
