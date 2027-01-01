'use client';

import { useEffect, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import { useSession } from 'next-auth/react';

// Hide a server-rendered private page as soon as this browser signs out or
// switches account, also in another tab. The refresh lets the server decide
// what the current account may see.
export function SameUser({
  userId,
  children,
}: {
  userId: string;
  children: ReactNode;
}) {
  const { data, status } = useSession();
  const router = useRouter();
  const changed = status !== 'loading' && data?.user?.id !== userId;
  useEffect(() => {
    if (changed) router.refresh();
  }, [changed, router]);
  return changed ? null : children;
}
