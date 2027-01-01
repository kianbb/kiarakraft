import { redirect } from 'next/navigation';

export default async function SellApplyPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  redirect(`/${(await params).locale}/sell`);
}
