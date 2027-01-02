'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import { getSession, useSession } from 'next-auth/react';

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

// update() restores the provider's value but not next-auth's visibility
// polling. Track only those session objects, including across client routes.
const restored = new WeakSet<object>();

export function useConfirmedUser(expected?: string) {
  const { data, status, update } = useSession();
  const current = data?.user?.id;
  const retry = useRef<() => void>(undefined);
  const [result, setResult] = useState<{
    session: typeof data;
    expected?: string;
    state: 'failed' | 'changed';
  }>();
  // Clearing an expired provider must not unhide the old account while
  // its replacement server page is still in flight.
  const check =
    result &&
    result.expected === expected &&
    (result.session === data || (!data && result.state === 'changed'))
      ? result.state
      : 'pending';
  // A result counts once. Without this, an earlier failure would match again
  // at the next sign-out and hide it.
  if (result && check === 'pending') setResult(undefined);

  useEffect(() => {
    if (status === 'loading' || check === 'changed') return;

    let controller: AbortController | undefined;
    async function verify() {
      if (data && !restored.has(data)) return;
      controller?.abort();
      controller = new AbortController();
      const { signal } = controller;
      const id = await confirmSession(signal);
      if (signal.aborted) return;
      if (id === null) {
        setResult({ session: data, expected, state: 'changed' });
        // update() ignores a null session. Broadcast a fresh read so the
        // shared header and other tabs drop the expired identity too.
        if (current) void getSession();
        return;
      }
      if (id && expected && id !== expected) {
        setResult({ session: data, expected, state: 'changed' });
        if (!current) return;
      } else if (id && id === current) {
        setResult(undefined);
      } else {
        // Keep a retry available if restoring the provider also fails.
        setResult({ session: data, expected, state: 'failed' });
      }
      if (id && id !== current) {
        const session = await update();
        if (session) restored.add(session);
      }
    }
    function revisit() {
      if (document.visibilityState === 'visible') void verify();
    }
    retry.current = verify;
    if (!current && check === 'pending') void verify();
    window.addEventListener('online', verify);
    window.addEventListener('focus', revisit);
    document.addEventListener('visibilitychange', revisit);
    return () => {
      retry.current = undefined;
      controller?.abort();
      window.removeEventListener('online', verify);
      window.removeEventListener('focus', revisit);
      document.removeEventListener('visibilitychange', revisit);
    };
  }, [data, current, status, update, expected, check]);

  return {
    current: check === 'pending' ? current : undefined,
    changed:
      check === 'changed' || !!(current && expected && current !== expected),
    failed: status !== 'loading' && check === 'failed',
    retry: () => retry.current?.(),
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
