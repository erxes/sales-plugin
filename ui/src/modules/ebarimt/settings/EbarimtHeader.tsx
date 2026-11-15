import { IconReceiptTax } from '@tabler/icons-react';
import type { ComponentProps } from 'react';
import { useTranslation } from 'react-i18next';
import { SettingsPage } from '~/components/SettingsPage.tsx';
import { SettingsHeader } from '~/components/SettingsTable.tsx';
import { paths } from '~/layout/paths.ts';

const useParent = () => {
  const { t } = useTranslation('sales');

  return { label: t('ebarimt', 'eBarimt'), to: paths.settingsEbarimt, icon: IconReceiptTax };
};

/** Sales › Settings › eBarimt › a list, and its add button. */
export const EbarimtHeader = ({
  title,
  addLabel,
  onAdd,
}: {
  title: string;
  addLabel?: string;
  onAdd?: () => void;
}) => <SettingsHeader parent={useParent()} title={title} addLabel={addLabel} onAdd={onAdd} />;

/** A settings page under Sales › Settings › eBarimt. */
export const EbarimtPage = (props: Omit<ComponentProps<typeof SettingsPage>, 'parent'>) => (
  <SettingsPage parent={useParent()} {...props} />
);
