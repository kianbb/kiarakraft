import { requireOperator } from '@/lib/operator';

export default async function AdminLayout({
  children,
  params,
}: {
  params: Promise<{ locale: string }>;
  children: React.ReactNode;
}) {
  await requireOperator((await params).locale);
  return <div data-admin-content>{children}</div>;
}
