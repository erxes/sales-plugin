import { IconSettings } from '@tabler/icons-react';
import { buttonVariants, PageHeader, TabButton } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { Link, useLocation } from 'react-router-dom';
import { paths } from '../layout/paths.ts';
import { useMe } from '../lib/me.ts';

/** The POS's name, its orders and covers, and its settings for who may change them. */
export const PosHeader = ({ posId, name }: { posId: string; name?: string }) => {
  const { t } = useTranslation('sales');
  const { pathname } = useLocation();
  const me = useMe();

  const tabs = [
    { path: paths.posOrders(posId), name: t('orders', 'Orders') },
    { path: paths.posCovers(posId), name: t('covers', 'Covers') },
  ];

  return (
    <PageHeader>
      <PageHeader.Start>
        <h1 className="truncate text-sm font-semibold">{name ?? t('pos', 'POS')}</h1>
        <nav aria-label={t('pos-pages', 'POS pages')} className="flex gap-1">
          {tabs.map((tab) => (
            <TabButton
              key={tab.path}
              variant="pill"
              active={pathname.startsWith(tab.path)}
              render={<Link to={tab.path} />}
            >
              {tab.name}
            </TabButton>
          ))}
        </nav>
      </PageHeader.Start>
      {me.can('pos.manage') && (
        <PageHeader.End>
          <Link
            to={paths.settingsPos(posId)}
            className={buttonVariants({ variant: 'ghost', size: 'sm' })}
          >
            <IconSettings className="size-4" />
            {t('settings', 'Settings')}
          </Link>
        </PageHeader.End>
      )}
    </PageHeader>
  );
};
