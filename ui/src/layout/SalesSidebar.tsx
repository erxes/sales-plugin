import {
  IconAlertTriangle,
  IconBuildingWarehouse,
  IconChevronDown,
  IconCoins,
  IconAward,
  IconDiscount,
  IconHistory,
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

/** Pricing plans, for members who may see them. */
const PricingGroup = () => {
  const { t } = useTranslation('sales');
  const { pathname } = useLocation();

  return (
    <Sidebar.Group>
      <Sidebar.GroupContent>
        <Sidebar.Menu>
          <Sidebar.MenuItem>
            <Sidebar.MenuButton
              render={<Link to={paths.pricing} />}
              isActive={pathname.startsWith(paths.pricing)}
            >
              <IconDiscount />
              <span>{t('pricing', 'Pricing')}</span>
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

/** Loyalty accounts and coupons, each for members who may see them. */
const LoyaltyGroup = () => {
  const { t } = useTranslation('sales');
  const me = useMe();
  const { pathname } = useLocation();

  return (
    <Sidebar.Group>
      <Sidebar.GroupLabel>{t('loyalty', 'Loyalty')}</Sidebar.GroupLabel>
      <Sidebar.GroupContent>
        <Sidebar.Menu>
          {me.sees('loyalty.view') && (
            <Sidebar.MenuItem>
              <Sidebar.MenuButton
                render={<Link to={paths.loyaltyAccounts} />}
                isActive={pathname.startsWith(paths.loyaltyAccounts)}
              >
                <IconAward />
                <span>{t('accounts', 'Accounts')}</span>
              </Sidebar.MenuButton>
            </Sidebar.MenuItem>
          )}
          {me.sees('loyalty.view') && (
            <>
              <Sidebar.MenuItem>
                <Sidebar.MenuButton
                  render={<Link to={paths.dealPoints} />}
                  isActive={
                    pathname.startsWith(paths.dealPoints) ||
                    pathname.startsWith(paths.dealPointInsights)
                  }
                >
                  <IconCoins />
                  <span>{t('deal-points', 'Deal points')}</span>
                </Sidebar.MenuButton>
              </Sidebar.MenuItem>
              <Sidebar.MenuItem>
                <Sidebar.MenuButton
                  render={<Link to={paths.posPoints} />}
                  isActive={
                    pathname.startsWith(paths.posPoints) ||
                    pathname.startsWith(paths.posPointInsights)
                  }
                >
                  <IconReceipt />
                  <span>{t('pos-points', 'POS points')}</span>
                </Sidebar.MenuButton>
              </Sidebar.MenuItem>
            </>
          )}
          {me.sees('coupon.view') && (
            <Sidebar.MenuItem>
              <Sidebar.MenuButton
                render={<Link to={paths.coupons} />}
                isActive={pathname.startsWith(paths.coupons)}
              >
                <IconTicket />
                <span>{t('coupons', 'Coupons')}</span>
              </Sidebar.MenuButton>
            </Sidebar.MenuItem>
          )}
        </Sidebar.Menu>
      </Sidebar.GroupContent>
    </Sidebar.Group>
  );
};

/** Boards with their pipelines, each POS with its orders, covers and reports, then pricing, eBarimt and Erkhet. */
export const SalesSidebar = () => {
  const me = useMe();

  return (
    <>
      <BoardsSidebar />
      <PosSidebar />
      {me.sees('pricing.view') && <PricingGroup />}
      {me.sees('ebarimt.view') && <EbarimtGroup />}
      {(me.sees('erkhet.view') || me.sees('deal.view') || me.sees('pos.view')) && <ErkhetGroup />}
      {(me.sees('loyalty.view') || me.sees('coupon.view')) && <LoyaltyGroup />}
    </>
  );
};
