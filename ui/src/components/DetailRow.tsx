import type { Icon } from '@tabler/icons-react';
import { PanelField } from 'erxes-ui';
import type { ReactNode } from 'react';

/** A record's read-only field, as core's panel rows are: icon and label, then the value. */
export const DetailRow = ({
  label,
  icon,
  children,
}: {
  label: string;
  icon: Icon;
  children: ReactNode;
}) => (
  <PanelField label={label} icon={icon} cell={false}>
    <span className="flex min-h-7 items-center break-words px-2 text-xs">{children || '—'}</span>
  </PanelField>
);
