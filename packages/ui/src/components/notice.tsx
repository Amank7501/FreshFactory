import type { ReactNode } from 'react';
import { cn } from '../lib/cn.js';

export function Notice({
  kind = 'info',
  children,
}: {
  kind?: 'info' | 'error';
  children: ReactNode;
}) {
  return (
    <div
      role={kind === 'error' ? 'alert' : 'status'}
      className={cn(
        'rounded-lg border px-4 py-3 text-sm',
        kind === 'error'
          ? 'border-destructive/40 bg-destructive/5 text-destructive'
          : 'border-primary/30 bg-primary/5',
      )}
    >
      {children}
    </div>
  );
}
