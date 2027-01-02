'use client';

import { useLayoutEffect, useRef, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';

export function TransferGuard({
  orderId,
  children,
}: {
  orderId: string;
  children: ReactNode;
}) {
  const router = useRouter();
  const panel = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const element = panel.current!;
    const listeners = new AbortController();
    let request: AbortController | undefined;

    // Mask synchronously before a browser snapshot, keeping the panel's space.
    function hide() {
      request?.abort();
      request = undefined;
      element.style.visibility = 'hidden';
    }

    async function check() {
      if (document.visibilityState !== 'visible') return hide();
      if (request) return;
      element.style.visibility = 'hidden';
      request = new AbortController();
      const { signal } = request;
      try {
        const response = await fetch(
          `/api/orders/${encodeURIComponent(orderId)}?view=transfer`,
          { cache: 'no-store', signal }
        );
        const pending = response.ok
          ? (await response.json()).pending
          : undefined;
        if (signal.aborted) return;
        if (
          pending === false ||
          response.status === 401 ||
          response.status === 404
        )
          router.refresh();
        // A buyer about to pay needs the details even if this check fails.
        else element.style.visibility = '';
      } catch {
        if (!signal.aborted) element.style.visibility = '';
      } finally {
        if (!signal.aborted) request = undefined;
      }
    }

    function restore(event: PageTransitionEvent) {
      if (event.persisted) void check();
    }

    // App Router history can remount a cached tree without a pageshow event.
    void check();
    const options = { signal: listeners.signal };
    window.addEventListener('popstate', check, options);
    window.addEventListener('pagehide', hide, options);
    window.addEventListener('pageshow', restore, options);
    window.addEventListener('focus', check, options);
    window.addEventListener('online', check, options);
    document.addEventListener('visibilitychange', check, options);
    return () => {
      listeners.abort();
      request?.abort();
    };
  }, [orderId, router]);

  return <div ref={panel}>{children}</div>;
}
