import { useQuery } from '@tanstack/react-query';
import { AlertCircleIcon, CalculatorIcon, ChevronRightIcon, TimerResetIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { Link, useNavigate } from 'react-router';
import { z } from 'zod';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { useMediaQuery } from '@/hooks/useMediaQuery';
import { useMultiQueryState } from '@/hooks/useQueryState';
import { formatDate } from '@/lib/dates';
import { orpc } from '@/lib/orpc';
import type { Cover } from '@/lib/types';
import { RecordSidePanel } from '@/modules/record-side-panel/RecordSidePanel';
import { usePanelWidth } from '@/modules/record-side-panel/panelWidth';
import { CoverForm } from './CoverForm';
import { CoverPeriod } from './CoverPeriod';
import { CoverStatusBadge } from './CoverStatus';
import { useFetchAmounts } from './useCoverForm';

/** The `?id=` of a cash-up not made yet. */
export const NEW_COVER = 'new';

const CoverMessage = ({
  icon: Icon,
  title,
  description,
  alert = false,
  children,
}: {
  icon: typeof AlertCircleIcon;
  title: string;
  description?: string;
  alert?: boolean;
  children?: ReactNode;
}) => (
  <div
    role={alert ? 'alert' : undefined}
    className="flex flex-auto flex-col items-center justify-center px-6 py-20 text-center"
  >
    <div className="mb-4 flex size-10 items-center justify-center rounded-full bg-muted text-muted-foreground">
      <Icon className="size-5" aria-hidden="true" />
    </div>
    <h2 className="text-sm font-medium">{title}</h2>
    {description && (
      <p className="mt-1 max-w-sm text-[13px] text-muted-foreground">{description}</p>
    )}
    {children && <div className="mt-5">{children}</div>}
  </div>
);

/**
 * A new cash-up: only its end to pick. Fetching the amounts makes it on the hub, which sets its
 * start and what its orders took, and opens it to be counted.
 */
const NewCover = () => {
  const [, setIds] = useMultiQueryState(z.object({ id: z.string() }));
  const amounts = useFetchAmounts(undefined, (cover) => setIds({ id: cover.id }));

  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <div className="border-b px-3 pb-2">
        <CoverPeriod
          beginAt={null}
          endAt={null}
          locked={false}
          loading={amounts.isPending}
          onFetch={amounts.mutate}
        />
      </div>
      <CoverMessage
        icon={CalculatorIcon}
        title="Хаалтын дүн татаагүй байна"
        description="Дуусах огноо, цагаа сонгоод системийн дүнг татна уу. Дараа нь бэлэн мөнгө болон бусад төлбөрөө тоолж оруулна."
      />
    </div>
  );
};

/** The cash-up `id` names, as the hub holds it. */
const CoverBody = ({ id, isPage, onDone }: { id: string; isPage: boolean; onDone: () => void }) => {
  const {
    data: cover,
    error,
    refetch,
  } = useQuery(orpc.covers.detail.queryOptions({ input: { id } }));

  if (error)
    return (
      <CoverMessage
        icon={AlertCircleIcon}
        title="Хаалтыг нээж чадсангүй"
        description={error.message}
        alert
      >
        <Button className="h-8 rounded px-3 text-[13px] font-medium" onClick={() => void refetch()}>
          Дахин оролдох
        </Button>
      </CoverMessage>
    );

  if (!cover)
    return (
      <div className="flex flex-col gap-2 p-3">
        {Array.from({ length: 6 }, (_, index) => (
          <Skeleton key={index} className="h-7 w-full" />
        ))}
      </div>
    );

  return <CoverForm key={cover.id} cover={cover} isPage={isPage} onDone={onDone} />;
};

const titleOf = (id: string, cover: Cover | undefined) => {
  if (id === NEW_COVER) return 'Шинэ хаалт';

  return cover ? `Хаалт · ${formatDate(cover.endAt)}` : 'Хаалт';
};

/**
 * A cash-up in the side panel beside the list, or filling the page (`/cover/detail`): its title
 * and status over the form, or a new one's end to pick.
 */
export const CoverRecord = ({
  id,
  mode,
  onClose,
}: {
  id: string;
  mode: 'page' | 'panel';
  onClose?: () => void;
}) => {
  const navigate = useNavigate();
  const mobile = useMediaQuery('(max-width: 767px)');
  const [width, setWidth] = usePanelWidth('pos_cover_panel_width');
  const isNew = id === NEW_COVER;
  const isPage = mode === 'page';

  const { data: cover } = useQuery({
    ...orpc.covers.detail.queryOptions({ input: { id } }),
    enabled: !isNew,
  });

  const title = <span className="truncate tabular-nums">{titleOf(id, cover)}</span>;

  const panel = isPage
    ? { expanded: true, expandedMode: 'page' as const }
    : { width, onWidthChange: mobile ? undefined : setWidth, expanded: mobile || undefined };

  return (
    <RecordSidePanel {...panel} expandable={false}>
      <RecordSidePanel.Header
        avatar={
          <span className="flex size-7 flex-none items-center justify-center rounded-full bg-muted text-muted-foreground">
            <TimerResetIcon className="size-4" aria-hidden="true" />
          </span>
        }
        title={
          isPage ? (
            <span className="flex min-w-0 items-center gap-1">
              <Link
                to="/cover"
                className="rounded-sm text-muted-foreground transition-colors hover:text-foreground"
              >
                Хаалтууд
              </Link>
              <ChevronRightIcon className="size-3.5 flex-none text-zinc-400" aria-hidden="true" />
              {title}
            </span>
          ) : (
            title
          )
        }
        actions={cover && <CoverStatusBadge status={cover.status} />}
        onClose={isPage ? undefined : onClose}
      />
      {isNew ? (
        <NewCover />
      ) : (
        <CoverBody
          id={id}
          isPage={isPage}
          onDone={isPage ? () => void navigate('/cover') : () => onClose?.()}
        />
      )}
    </RecordSidePanel>
  );
};
