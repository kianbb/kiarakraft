import { requireOperator } from '@/lib/operator';
import { SameUser } from '@/components/SameUser';
import { WorkMenu } from './WorkMenu';

export default async function AdminLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ locale: string }>;
}) {
  const operator = await requireOperator((await params).locale);
  return (
    <SameUser userId={operator.id}>
      <div data-admin-content>
        <WorkMenu />
        {children}
      </div>
    </SameUser>
  );
}
