import type { ReactNode } from 'react';

/** One term and its value in a `<dl>`, the term in a fixed column. */
export const DetailRow = ({ label, children }: { label: string; children: ReactNode }) => (
  <div className="flex gap-2 text-sm">
    <dt className="w-32 shrink-0 text-muted-foreground">{label}</dt>
    <dd className="min-w-0 flex-1">{children}</dd>
  </div>
);
