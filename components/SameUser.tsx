'use client';

import { useEffect, useState, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import { useSession } from 'next-auth/react';

// next-auth reports a failed request as unauthenticated too. Only a
// successful, explicit null confirms sign-out. Undefined means unknown.
export async function confirmSession(
  signal?: AbortSignal
): Promise<string | null | undefined> {
  try {
    const response = await fetch('/api/auth/session', {
      cache: 'no-store',
      signal,
    });
    if (!response.ok) return;
    const session = await response.json();
    if (session === null) return null;
    const id = session?.user?.id;
    if (typeof id === 'string' && id) return id;
  } catch {
    // Offline, aborted or invalid response.
  }
}

export function useConfirmedUser(expected?: string) {
  const { data, status, update } = useSession();
  const current = data?.user?.id;
  const [check, setCheck] = useState<'pending' | 'failed' | 'changed'>(
    'pending'
  );
  if (current && check !== 'pending') setCheck('pending');

  useEffect(() => {
    if (status !== 'unauthenticated' || check === 'changed') return;
    let controller: AbortController | undefined;
    async function verify() {
      controller?.abort();
      controller = new AbortController();
      const { signal } = controller;
      const id = await confirmSession(signal);
      if (signal.aborted) return;
      if (id === null || (id && expected && id !== expected)) {
        setCheck('changed');
        return;
      }
      // If restoring the provider also fails, wait for a retry instead
      // of looping between loading and unauthenticated.
      setCheck('failed');
      if (id) void update();
    }
    if (check === 'pending') void verify();
    window.addEventListener('online', verify);
    window.addEventListener('focus', verify);
    return () => {
      controller?.abort();
      window.removeEventListener('online', verify);
      window.removeEventListener('focus', verify);
    };
  }, [status, update, expected, check]);

  return {
    current,
    changed:
      check === 'changed' || !!(current && expected && current !== expected),
    failed: status === 'unauthenticated' && check === 'failed',
    retry: () => setCheck('pending'),
  };
}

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
  const router = useRouter();
  const { changed } = useConfirmedUser(userId);
  useEffect(() => {
    if (changed) router.refresh();
  }, [changed, router]);
  return changed ? null : children;
}
