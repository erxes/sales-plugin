import { IconBuildingStore, IconChevronDown } from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import { cn, Sidebar } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useLocation } from 'react-router-dom';
import { useMe } from '~/lib/me.ts';
import type { Pos } from '~/lib/types.ts';
import { orpc } from '~/orpc.ts';
import { paths } from './paths.ts';

const PosGroup = ({ pos }: { pos: Pos }) => {
  const { t } = useTranslation('sales');
  const { pathname } = useLocation();
  const [open, setOpen] = useState(true);

  const me = useMe();

  const links = [
    { path: paths.posOrders(pos.id), name: t('orders', 'Orders') },
    { path: paths.posCovers(pos.id), name: t('covers', 'Covers') },
    { path: paths.posSummary(pos.id), name: t('summary', 'Summary') },
    { path: paths.posProducts(pos.id), name: t('product-sales', 'Product sales') },
    { path: paths.posLines(pos.id), name: t('sold-lines', 'Sold lines') },
    { path: paths.posBuyers(pos.id), name: t('buyers', 'Buyers') },
    ...(me.sees('papa.view')
      ? [{ path: paths.posDeliveries(pos.id), name: t('papa-deliveries', 'Papa deliveries') }]
      : []),
  ];

  return (
    <Sidebar.MenuItem>
      <Sidebar.MenuButton aria-expanded={open} onClick={() => setOpen((value) => !value)}>
        <IconBuildingStore />
        <span className="min-w-0 flex-1 truncate">{pos.name}</span>
        <IconChevronDown
          className={cn('size-4 text-muted-foreground transition-transform', !open && '-rotate-90')}
        />
      </Sidebar.MenuButton>
      {open && (
        <Sidebar.Sub>
          {links.map((link) => (
            <Sidebar.SubItem key={link.path}>
              <Sidebar.SubButton
                render={<Link to={link.path} />}
                isActive={pathname.startsWith(link.path)}
              >
                <span>{link.name}</span>
              </Sidebar.SubButton>
            </Sidebar.SubItem>
          ))}
        </Sidebar.Sub>
      )}
    </Sidebar.MenuItem>
  );
};

/** Each POS with its orders, covers and reports, for members who may see orders. */
export const PosSidebar = () => {
  const { t } = useTranslation('sales');
  const me = useMe();
  const allowed = me.sees('pos.view') && me.sees('pos_order.view');
  const list = useQuery({ ...orpc.pos.list.queryOptions({ input: {} }), enabled: allowed });

  if (!allowed || !list.data?.length) return null;

  return (
    <Sidebar.Group>
      <Sidebar.GroupLabel>{t('point-of-sale', 'Point of sale')}</Sidebar.GroupLabel>
      <Sidebar.GroupContent>
        <Sidebar.Menu>
          {list.data.map((pos) => (
            <PosGroup key={pos.id} pos={pos} />
          ))}
        </Sidebar.Menu>
      </Sidebar.GroupContent>
    </Sidebar.Group>
  );
};
