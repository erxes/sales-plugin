import {
  IconAlertTriangle,
  IconChevronDown,
  IconLayoutKanban,
  IconReceiptTax,
} from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import { cn, Sidebar, Skeleton } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useLocation } from 'react-router-dom';
import { useMe } from '../lib/me.ts';
import type { Board } from '../lib/types.ts';
import { orpc } from '../orpc.ts';
import { paths } from './paths.ts';
import { PosSidebar } from './PosSidebar.tsx';

const BoardGroup = ({ board }: { board: Board }) => {
  const { pathname } = useLocation();
  const [open, setOpen] = useState(true);

  return (
    <Sidebar.MenuItem>
      <Sidebar.MenuButton
        className="px-2"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
      >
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
    <Sidebar.Group className="px-2 py-1">
      <Sidebar.GroupLabel>{t('boards', 'Boards')}</Sidebar.GroupLabel>
      <Sidebar.GroupContent>
        <Sidebar.Menu>
          {boards.isPending && [0, 1].map((index) => <Skeleton key={index} className="my-1 h-6" />)}
          {boards.error && (
            <p className="flex items-center gap-2 px-2 py-1 text-xs text-destructive">
              <IconAlertTriangle className="size-4" />
              {t('boards-failed', 'Boards did not load')}
            </p>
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
    <Sidebar.Group className="px-2 py-1">
      <Sidebar.GroupLabel>{t('ebarimt', 'eBarimt')}</Sidebar.GroupLabel>
      <Sidebar.GroupContent>
        <Sidebar.Menu>
          <Sidebar.MenuItem>
            <Sidebar.MenuButton
              className="px-2"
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

/** Boards with their pipelines, each POS with its orders and covers, then eBarimt. */
export const SalesSidebar = () => {
  const me = useMe();

  return (
    <>
      <BoardsSidebar />
      <PosSidebar />
      {me.sees('ebarimt.view') && <EbarimtGroup />}
    </>
  );
};
