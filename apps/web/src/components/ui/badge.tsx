import * as React from 'react';
import { cn } from '@/lib/utils';

export function Badge({
  className,
  variant = 'teal',
  ...props
}: React.HTMLAttributes<HTMLSpanElement> & {
  variant?: 'teal' | 'sky' | 'neutral' | 'emerald';
}) {
  const styles = {
    teal: 'bg-teal-50 text-teal-800 border-teal-100',
    sky: 'bg-sky-50 text-sky-800 border-sky-200',
    emerald: 'bg-emerald-50 text-emerald-800 border-emerald-200',
    neutral: 'bg-slate-100 text-slate-700 border-slate-200',
  }[variant];

  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-semibold',
        styles,
        className,
      )}
      {...props}
    />
  );
}
