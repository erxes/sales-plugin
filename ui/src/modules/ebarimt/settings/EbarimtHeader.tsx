import { IconReceiptTax } from '@tabler/icons-react';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { SettingsHeader } from '~/components/SettingsTable.tsx';
import { paths } from '~/layout/paths.ts';

/** Sales › Settings › eBarimt › the page; its add button or Save at the end. */
export const EbarimtHeader = ({
  title,
  addLabel,
  onAdd,
  children,
}: {
  title: string;
  addLabel?: string;
  onAdd?: () => void;
  children?: ReactNode;
}) => {
  const { t } = useTranslation('sales');

  return (
    <SettingsHeader
      parent={{ label: t('ebarimt', 'eBarimt'), to: paths.settingsEbarimt, icon: IconReceiptTax }}
      title={title}
      addLabel={addLabel}
      onAdd={onAdd}
    >
      {children}
    </SettingsHeader>
  );
};
