import { useEffect, useRef, type RefObject } from 'react';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';
import { useRecordTable } from './recordTableContext';
import { TableCell, TableRow } from './Table';

/** A record row, one `h-cell` high. */
export const RecordTableRow = ({ className, ...props }: Parameters<typeof TableRow>[0]) => (
  <TableRow className={cn('h-cell', className)} {...props} />
);

/** The rows of the data, each cell placed as its column. */
export const RecordTableRowList = () => {
  const { rows } = useRecordTable();

  return rows.map((row, rowIndex) => (
    <RecordTableRow key={row.id} data-state={row.selected ? 'selected' : undefined}>
      {row.cells.map((cell) => (
        <TableCell
          key={cell.id}
          className={cn(
            'isolate p-0 transition-colors',
            cell.pinned && 'sticky z-1',
            rowIndex === 0 && 'border-t',
          )}
          style={{ width: cell.width, left: cell.left }}
        >
          {cell.content}
        </TableCell>
      ))}
    </RecordTableRow>
  ));
};

/** Grey rows while the data loads; with `handleInView`, it runs once they scroll into `root`. */
export const RecordTableRowSkeleton = ({
  rows = 1,
  handleInView,
  root,
}: {
  rows?: number;
  handleInView?: () => void;
  root?: RefObject<HTMLElement | null>;
}) => {
  const { visibleColumnIds } = useRecordTable();
  const ref = useRef<HTMLTableRowElement>(null);

  useEffect(() => {
    const element = ref.current;

    if (!element || !handleInView) return;

    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry?.isIntersecting) handleInView();
      },
      { root: root?.current ?? null, rootMargin: '200px 0px' },
    );

    observer.observe(element);

    return () => observer.disconnect();
  }, [handleInView, root]);

  return Array.from({ length: rows }, (_, row) => (
    <RecordTableRow key={row} ref={row === 0 ? ref : undefined}>
      {visibleColumnIds.map((columnId) => (
        <TableCell key={columnId} className="border-r-0 px-2 group-hover/table-row:bg-background">
          <Skeleton className="h-4 w-full min-w-4" />
        </TableCell>
      ))}
    </RecordTableRow>
  ));
};
