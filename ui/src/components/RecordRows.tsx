import { RecordLink, type RecordRef, Skeleton, Spinner } from 'erxes-ui';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { useLoadMore } from '~/lib/useLoadMore.ts';

const Note = ({ children }: { children: ReactNode }) => (
  <p className="py-1.5 text-sm text-muted-foreground">{children}</p>
);

/** A panel tab of one list: the button that adds to it first, then its rows. */
export const RecordTab = ({ add, children }: { add?: ReactNode; children: ReactNode }) => (
  <div className="flex flex-col gap-2 px-4 py-3">
    {add && <div className="flex">{add}</div>}
    {children}
  </div>
);

/** A list of records in a panel tab: loading, its error, "none yet", or the rows. */
export const RecordRows = ({
  loading,
  error,
  denied,
  empty,
  pages,
  children,
}: {
  loading: boolean;
  error: Error | null;
  /** Why the member can't see them, when they can't. */
  denied?: string;
  empty: boolean;
  /** The list's query, when it has more pages: the next one loads as the tab scrolls to its end. */
  pages?: Parameters<typeof useLoadMore>[0];
  children: ReactNode;
}) => {
  const { t } = useTranslation('sales');

  if (denied) return <Note>{denied}</Note>;

  if (loading) return <Skeleton className="h-9" />;

  if (error) return <Note>{error.message}</Note>;

  if (empty) return <Note>{t('none-yet', 'None yet')}</Note>;

  return (
    <>
      {/* A row's hover reaches past its text, which lines up with the tab's. */}
      <ul className="-mx-2 flex flex-col">{children}</ul>
      {pages && <MorePages {...pages} />}
    </>
  );
};

/** The list's end: it loads the next page when it scrolls into view. */
const MorePages = (pages: Parameters<typeof useLoadMore>[0]) => {
  const sentinel = useLoadMore(pages);

  return <div ref={sentinel}>{pages.isFetchingNextPage && <Spinner size="sm" />}</div>;
};

/** One record: its name and amount, then where it stands and when; the row is its link. */
export const RecordRow = ({
  record,
  name,
  amount,
  status,
  date,
}: {
  record: RecordRef;
  name: string;
  amount: string;
  status: ReactNode;
  date: string;
}) => (
  <li>
    {/* The spaces between the parts keep them apart in the name screen readers read out. */}
    <RecordLink record={record} look="row">
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="flex min-w-0 items-center gap-3">
          <span className="truncate font-medium">{name}</span>{' '}
          <span className="ml-auto flex-none tabular-nums">{amount}</span>
        </span>{' '}
        <span className="flex min-w-0 items-center gap-3 text-xs text-muted-foreground">
          <span className="truncate">{status}</span>{' '}
          <span className="ml-auto flex-none">{date}</span>
        </span>
      </span>
    </RecordLink>
  </li>
);
