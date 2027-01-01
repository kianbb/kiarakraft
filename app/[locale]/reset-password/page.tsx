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
  return { referrer: 'same-origin', title: t('resetPassword') };
}

export default async function ResetPasswordPage({
  searchParams,
}: {
  searchParams: Promise<{ token?: string }>;
}) {
  const { token } = await searchParams;
  const value = typeof token === 'string' && token.length <= 80 ? token : null;
  return <RecoveryForm key={value} token={value} />;
}
