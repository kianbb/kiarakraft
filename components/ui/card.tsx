import type { ComponentProps } from 'react';
import { cn } from '@/lib/utils';

export function Card({ className, ...props }: ComponentProps<'div'>) {
  return (
    <div
      className={cn(
        'rounded-panel border border-seam bg-porcelain text-ink',
        className
      )}
      {...props}
    />
  );
}
