import type { ComponentProps } from 'react';
import { cn } from '@/lib/utils';

export function Skeleton({ className, ...props }: ComponentProps<'div'>) {
  return (
    <div
      className={cn('rounded-control bg-clay-strong', className)}
      {...props}
      aria-hidden="true"
    />
  );
}
