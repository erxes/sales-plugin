import { IconBuildingStore } from '@tabler/icons-react';
import { PageHeader } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { PageBreadcrumb } from '~/components/PageBreadcrumb.tsx';
import { paths } from '~/layout/paths.ts';
import { useMe } from '~/lib/me.ts';

/**
 * Sales › the POS › Orders or Covers. Orders and covers are separate routes in
 * the sidebar; the POS's name opens its settings for members who may change them.
 */
export const PosHeader = ({
  posId,
  name,
  page,
}: {
  posId: string;
  name?: string;
  page: string;
}) => {
  const { t } = useTranslation('sales');
  const me = useMe();

  return (
    <PageHeader>
      <PageHeader.Start variant="flush">
        <PageBreadcrumb
          items={[
            {
              label: name ?? t('pos', 'POS'),
              icon: IconBuildingStore,
              to: me.can('pos.manage') ? paths.settingsPos(posId) : undefined,
            },
            { label: page },
          ]}
        />
      </PageHeader.Start>
    </PageHeader>
  );
};
