import {
  IconAlertTriangle,
  IconBuildingWarehouse,
  IconChevronDown,
  IconCoins,
  IconAward,
  IconGift,
  IconGiftCard,
  IconHistory,
  IconLayoutDashboard,
  IconLayoutKanban,
  IconReceipt,
  IconReceiptTax,
  IconTicket,
} from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import { cn, Sidebar } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useLocation } from 'react-router-dom';
import { useMe } from '~/lib/me.ts';
import type { Board } from '~/lib/types.ts';
import { orpc } from '~/orpc.ts';
import { paths } from './paths.ts';
import { PosSidebar } from './PosSidebar.tsx';

const BoardGroup = ({ board }: { board: Board }) => {
  const { pathname } = useLocation();
  const [open, setOpen] = useState(true);

  return (
    <Sidebar.MenuItem>
      <Sidebar.MenuButton aria-expanded={open} onClick={() => setOpen((value) => !value)}>
        <IconLayoutKanban />
        <span className="min-w-0 flex-1 truncate">{board.name}</span>
        <IconChevronDown
          className={cn('size-4 text-muted-foreground transition-transform', !open && '-rotate-90')}
        />
      </Sidebar.MenuButton>
      {open && (
        <Sidebar.Sub>
          {board.pipelines.map((pipeline) => (
            <Sidebar.SubItem key={pipeline.id}>
              <Sidebar.SubButton
                render={<Link to={paths.pipeline(pipeline.id)} />}
                isActive={pathname.startsWith(paths.pipeline(pipeline.id))}
              >
                <span>{pipeline.name}</span>
              </Sidebar.SubButton>
            </Sidebar.SubItem>
          ))}
        </Sidebar.Sub>
      )}
    </Sidebar.MenuItem>
  );
};

/** Boards and the pipelines in each that the member can see. */
const BoardsSidebar = () => {
  const { t } = useTranslation('sales');
  const boards = useQuery(orpc.boards.list.queryOptions({ input: {} }));

  return (
    <Sidebar.Group>
      <Sidebar.GroupLabel>{t('boards', 'Boards')}</Sidebar.GroupLabel>
      <Sidebar.GroupContent>
        <Sidebar.Menu>
          {boards.isPending &&
            [0, 1].map((index) => (
              <Sidebar.MenuItem key={index}>
                <Sidebar.MenuSkeleton />
              </Sidebar.MenuItem>
            ))}
          {boards.error && (
            <Sidebar.MenuItem>
              <p className="flex items-center gap-2 px-2 py-1 text-xs text-destructive-text">
                <IconAlertTriangle className="size-4" />
                {t('boards-failed', 'Boards did not load')}
              </p>
            </Sidebar.MenuItem>
          )}
          {boards.data?.map((board) => (
            <BoardGroup key={board.id} board={board} />
          ))}
        </Sidebar.Menu>
      </Sidebar.GroupContent>
    </Sidebar.Group>
  );
};

/** Tax receipts, for members who may see them. */
const EbarimtGroup = () => {
  const { t } = useTranslation('sales');
  const { pathname } = useLocation();

  return (
    <Sidebar.Group>
      <Sidebar.GroupLabel>{t('ebarimt', 'eBarimt')}</Sidebar.GroupLabel>
      <Sidebar.GroupContent>
        <Sidebar.Menu>
          <Sidebar.MenuItem>
            <Sidebar.MenuButton
              render={<Link to={paths.ebarimtReceipts} />}
              isActive={pathname.startsWith(paths.ebarimtReceipts)}
            >
              <IconReceiptTax />
              <span>{t('receipts', 'Receipts')}</span>
            </Sidebar.MenuButton>
          </Sidebar.MenuItem>
        </Sidebar.Menu>
      </Sidebar.GroupContent>
    </Sidebar.Group>
  );
};

/** What went to Erkhet, and its stock; the history only for members who may see it. */
const ErkhetGroup = () => {
  const { t } = useTranslation('sales');
  const { pathname } = useLocation();
  const me = useMe();

  const items = [
    me.sees('erkhet.view') && {
      to: paths.erkhetHistory,
      icon: IconHistory,
      label: t('erkhet-history', 'Sync history'),
    },
    {
      to: paths.erkhetRemainders,
      icon: IconBuildingWarehouse,
      label: t('erkhet-remainders', 'Stock'),
    },
  ].filter((item) => item !== false);

  return (
    <Sidebar.Group>
      <Sidebar.GroupLabel>{t('erkhet', 'Erkhet')}</Sidebar.GroupLabel>
      <Sidebar.GroupContent>
        <Sidebar.Menu>
          {items.map((item) => (
            <Sidebar.MenuItem key={item.to}>
              <Sidebar.MenuButton
                render={<Link to={item.to} />}
                isActive={pathname.startsWith(item.to)}
              >
                <item.icon />
                <span>{item.label}</span>
              </Sidebar.MenuButton>
            </Sidebar.MenuItem>
          ))}
        </Sidebar.Menu>
      </Sidebar.GroupContent>
    </Sidebar.Group>
  );
};

type LoyaltyItem = { to: string; also?: string; icon: typeof IconAward; label: string };

/** Loyalty's pages, each for members who may see it: the overview first. */
const LoyaltyGroup = () => {
  const { t } = useTranslation('sales');
  const me = useMe();
  const { pathname } = useLocation();
  const loyalty = me.sees('loyalty.view');

  const items = [
    loyalty && {
      to: paths.loyaltyOverview,
      icon: IconLayoutDashboard,
      label: t('overview', 'Overview'),
    },
    loyalty && { to: paths.loyaltyAccounts, icon: IconAward, label: t('accounts', 'Accounts') },
    loyalty && {
      to: paths.dealPoints,
      also: paths.dealPointInsights,
      icon: IconCoins,
      label: t('deal-points', 'Deal points'),
    },
    loyalty && {
      to: paths.posPoints,
      also: paths.posPointInsights,
      icon: IconReceipt,
      label: t('pos-points', 'POS points'),
    },
    me.sees('coupon.view') && {
      to: paths.coupons,
      icon: IconTicket,
      label: t('coupons', 'Coupons'),
    },
    me.sees('voucher.view') && {
      to: paths.vouchers,
      icon: IconGiftCard,
      label: t('vouchers', 'Vouchers'),
    },
    loyalty && {
      to: paths.loyaltyAssignments,
      icon: IconGift,
      label: t('loyalty-assignments', 'Assignments'),
    },
  ].filter((item): item is LoyaltyItem => item !== false);

  return (
    <Sidebar.Group>
      <Sidebar.GroupLabel>{t('loyalty', 'Loyalty')}</Sidebar.GroupLabel>
      <Sidebar.GroupContent>
        <Sidebar.Menu>
          {items.map((item) => (
            <Sidebar.MenuItem key={item.to}>
              <Sidebar.MenuButton
                render={<Link to={item.to} />}
                isActive={[item.to, item.also].some(
                  (path) => path !== undefined && pathname.startsWith(path),
                )}
              >
                <item.icon />
                <span>{item.label}</span>
              </Sidebar.MenuButton>
            </Sidebar.MenuItem>
          ))}
        </Sidebar.Menu>
      </Sidebar.GroupContent>
    </Sidebar.Group>
  );
};

/** Boards with their pipelines, each POS with its orders, covers and reports, then eBarimt, Erkhet and loyalty. */
export const SalesSidebar = () => {
  const me = useMe();

  return (
    <>
      <BoardsSidebar />
      <PosSidebar />
      {me.sees('ebarimt.view') && <EbarimtGroup />}
      {(me.sees('erkhet.view') || me.sees('deal.view') || me.sees('pos.view')) && <ErkhetGroup />}
      {(me.sees('loyalty.view') || me.sees('coupon.view') || me.sees('voucher.view')) && (
        <LoyaltyGroup />
      )}
    </>
  );
};
