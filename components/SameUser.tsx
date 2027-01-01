'use client';

import { useEffect, useState, type ReactNode } from 'react';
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
  const { data, status, update } = useSession();
  const router = useRouter();
  const [signedOut, setSignedOut] = useState(false);
  const current = data?.user?.id;

  // next-auth also reports "signed out" when its request fails, and keeps
  // doing so. Ask once more before taking a page away from someone who only
  // lost the connection.
  useEffect(() => {
    if (status !== 'unauthenticated') return;
    const controller = new AbortController();
    const { signal } = controller;
    async function check() {
      try {
        const response = await fetch('/api/auth/session', {
          cache: 'no-store',
          signal,
        });
        if (!response.ok) return;
        const session = await response.json();
        if (signal.aborted) return;
        if (session?.user?.id === userId) void update();
        else setSignedOut(true);
      } catch {
        // Still offline: nothing new can load, and nothing has changed.
      }
    }
    void check();
    window.addEventListener('online', check);
    window.addEventListener('focus', check);
    return () => {
      controller.abort();
      window.removeEventListener('online', check);
      window.removeEventListener('focus', check);
    };
  }, [status, update, userId]);

  const changed = current
    ? current !== userId
    : status === 'unauthenticated' && signedOut;
  useEffect(() => {
    if (changed) router.refresh();
  }, [changed, router]);
  return changed ? null : children;
}
