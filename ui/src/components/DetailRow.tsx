import type { Icon } from '@tabler/icons-react';
import { PanelField } from 'erxes-ui';
import type { ReactNode } from 'react';

/**
 * A record's read-only field, as core's panel rows are: icon and label, then the value. One the
 * record lacks waits behind its section's "Show empty fields".
 */
export const DetailRow = ({
  label,
  icon,
  children,
}: {
  label: string;
  icon: Icon;
  children: ReactNode;
}) => (
  <PanelField label={label} icon={icon} cell={false} empty={!children}>
    <span className="flex min-h-8 min-w-0 flex-wrap items-center gap-1 px-2 py-1 wrap-anywhere">
      {children || '—'}
    </span>
  </PanelField>
);
