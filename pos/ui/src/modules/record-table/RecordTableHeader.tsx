import { cn } from '@/lib/utils';
import { RecordTableColumnSelector } from './RecordTableColumnSelector';
import { RecordTableHead } from './RecordTableHead';
import { useRecordTable } from './recordTableContext';
import { TableHeader, TableRow } from './Table';
import type { HeadView } from './tableView';

const SELECTOR_WIDTH = 32;

/** The first wide enough data column, which the column menu's button covers the start of. */
const selectorSlot = (headers: HeadView[]) => {
  let offset = 0;

  for (const head of headers) {
    if (!head.structural && head.size >= SELECTOR_WIDTH * 2) return { offset, coveredId: head.id };

    offset += head.size;
  }

  return { offset: 0, coveredId: headers[0]?.id };
};

/** The header row; with `showColumnSelector`, the column menu sits at its start. */
export const RecordTableHeader = ({
  showColumnSelector = false,
}: {
  showColumnSelector?: boolean;
}) => {
  const { headers } = useRecordTable();
  const anchor = headers[0];
  const anchorIsStructural = Boolean(anchor?.structural);

  const { offset, coveredId } = anchorIsStructural
    ? { offset: 0, coveredId: undefined }
    : selectorSlot(headers);

  return (
    <TableHeader>
      <TableRow className="[&>td]:border-b-0">
        {headers.map((head) => {
          const isAnchor = showColumnSelector && head.id === anchor?.id;
          const isCovered = showColumnSelector && head.id === coveredId;

          return (
            <RecordTableHead key={head.id} head={head} className={isAnchor ? 'z-4' : undefined}>
              {isCovered ? <div className="pl-8">{head.content}</div> : head.content}
              {isAnchor && (
                <div
                  className={cn(
                    'absolute top-0 z-20 h-full bg-sidebar',
                    anchorIsStructural ? 'w-full' : 'w-8 border-r',
                  )}
                  style={{ left: offset }}
                >
                  <RecordTableColumnSelector />
                </div>
              )}
            </RecordTableHead>
          );
        })}
      </TableRow>
    </TableHeader>
  );
};
