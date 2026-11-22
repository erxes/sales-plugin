import { IconBriefcase2 } from '@tabler/icons-react';
import { AppBreadcrumb, type Crumb } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { paths } from '~/layout/paths.ts';

/** The page's place: Sales, then each level. */
export const PageBreadcrumb = ({ items }: { items: Crumb[] }) => {
  const { t } = useTranslation('sales');

  return (
    <AppBreadcrumb
      items={[{ label: t('sales', 'Sales'), to: paths.deals, icon: IconBriefcase2 }, ...items]}
    />
  );
};
