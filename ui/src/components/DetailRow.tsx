import type { Icon } from '@tabler/icons-react';
import type { ReactNode } from 'react';
import { FormRow } from './FormSheet.tsx';

/** A record's field shown in its panel, as core's are: icon and label, then the value. */
export const DetailRow = ({
  label,
  icon,
  children,
}: {
  label: string;
  icon: Icon;
  children: ReactNode;
}) => (
  <FormRow label={label} icon={icon}>
    <span className="flex min-h-8 items-center break-words">{children || '—'}</span>
  </FormRow>
);
