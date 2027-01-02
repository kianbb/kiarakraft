'use client';

import { useEffect, useRef, type ReactNode } from 'react';

export function Notice({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    ref.current?.focus();
  }, []);
  return (
    <div
      ref={ref}
      tabIndex={-1}
      role="alert"
      className="space-y-2 rounded-panel bg-warning-surface p-4 text-warning wrap-anywhere"
    >
      {children}
    </div>
  );
}
