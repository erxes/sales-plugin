import {
  IconAlertTriangle,
  IconBuildingWarehouse,
  IconChevronDown,
  IconGift,
  IconGiftCard,
  IconHistory,
  IconLayoutKanban,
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

type LinkItem = { to: string; icon: typeof IconGift; label: string };

/** A labelled group of page links; the one whose page is open shows as active. */
const LinkGroup = ({ label, items }: { label: string; items: (LinkItem | false)[] }) => {
  const { pathname } = useLocation();

  return (
    <Sidebar.Group>
      <Sidebar.GroupLabel>{label}</Sidebar.GroupLabel>
      <Sidebar.GroupContent>
        <Sidebar.Menu>
          {items
            .filter((item): item is LinkItem => item !== false)
            .map((item) => (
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

/** What went to Erkhet, and its stock; the history only for members who may see it. */
const ErkhetGroup = () => {
  const { t } = useTranslation('sales');
  const me = useMe();

  return (
    <LinkGroup
      label={t('erkhet', 'Erkhet')}
      items={[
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
      ]}
    />
  );
};

/**
 * Loyalty's pages, each for members who may see it. Accounts and their points are core's, in
 * its own Loyalty pages.
 */
const LoyaltyGroup = () => {
  const { t } = useTranslation('sales');
  const me = useMe();

  return (
    <LinkGroup
      label={t('loyalty', 'Loyalty')}
      items={[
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
        me.sees('loyalty.view') && {
          to: paths.loyaltyAssignments,
          icon: IconGift,
          label: t('loyalty-assignments', 'Assignments'),
        },
      ]}
    />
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
