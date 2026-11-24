import { ArrowUpDownIcon, CheckCircle2Icon, CircleIcon, XCircleIcon } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { useConfig } from '@/hooks/useConfig';
import { formatDate } from '@/lib/dates';
import type { Cover } from '@/lib/types';
import { CoverItemAction } from './CoverItemAction';

const STATUS_ICONS: Record<Cover['status'], typeof CircleIcon> = {
  new: CircleIcon,
  reconf: XCircleIcon,
  confirm: CheckCircle2Icon,
};

const PAGE_SIZE = 10;

/**
 * The cash-up's status, and under a confirmed one whether erxes has it yet: the hub sends it once
 * it is online, and shows why erxes refused one.
 */
const Status = ({ cover }: { cover: Cover }) => {
  const Icon = STATUS_ICONS[cover.status];
  const waiting = cover.status === 'confirm' && cover.syncState !== 'synced';

  return (
    <div className="min-w-[100px]">
      <div className="flex items-center">
        <Icon className="mr-2 h-4 w-4 text-muted-foreground" />
        <span>{cover.status}</span>
      </div>
      {waiting && cover.syncState !== 'refused' && (
        <small className="text-muted-foreground">erxes рүү илгээгдээгүй</small>
      )}
      {waiting && cover.syncState === 'refused' && (
        <small className="text-destructive">erxes татгалзсан: {cover.syncError}</small>
      )}
    </div>
  );
};

/** Previous and Next, as the old table paged. */
const Pager = ({
  page,
  pages,
  onPage,
}: {
  page: number;
  pages: number;
  onPage: (page: number) => void;
}) => (
  <div className="flex items-center justify-end space-x-2 py-4">
    <div className="space-x-2">
      <Button variant="outline" size="sm" onClick={() => onPage(page - 1)} disabled={page === 0}>
        Previous
      </Button>
      <Button
        variant="outline"
        size="sm"
        onClick={() => onPage(page + 1)}
        disabled={page >= pages - 1}
      >
        Next
      </Button>
    </div>
  </div>
);

/** The cash-ups, ten a page, sorted by their start when the date header is pressed. */
export const CoverTable = ({ covers }: { covers: Cover[] }) => {
  const { config } = useConfig();
  const [ascending, setAscending] = useState<boolean | null>(null);
  const [page, setPage] = useState(0);
  const emails = new Map(config.users.map((user) => [user.id, user.email ?? '']));

  const sorted =
    ascending === null
      ? covers
      : covers.toSorted(
          (a, b) => (a.beginAt.getTime() - b.beginAt.getTime()) * (ascending ? 1 : -1),
        );

  const pages = Math.max(1, Math.ceil(sorted.length / PAGE_SIZE));
  const current = Math.min(page, pages - 1);
  const rows = sorted.slice(current * PAGE_SIZE, (current + 1) * PAGE_SIZE);

  return (
    <div className="w-full py-4">
      <div className="rounded-md border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>
                <Button variant="ghost" onClick={() => setAscending(ascending !== true)}>
                  огноо/эхлэх - төгсөх/
                  <ArrowUpDownIcon className="ml-2 h-4 w-4" />
                </Button>
              </TableHead>
              <TableHead>Tөлөв</TableHead>
              <TableHead>Хаалт үүсгэсэн</TableHead>
              <TableHead>Хаалт өөрчилсөн</TableHead>
              <TableHead />
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((cover) => (
              <TableRow key={cover.id}>
                <TableCell>
                  <div className="lowercase">
                    {formatDate(cover.beginAt)} - {formatDate(cover.endAt)}
                  </div>
                </TableCell>
                <TableCell>
                  <Status cover={cover} />
                </TableCell>
                <TableCell>
                  <div className="lowercase">{emails.get(cover.userId) || '-'}</div>
                </TableCell>
                <TableCell>
                  <div className="lowercase">
                    {(cover.updatedBy && emails.get(cover.updatedBy)) || '-'}
                  </div>
                </TableCell>
                <TableCell>
                  <CoverItemAction cover={cover} />
                </TableCell>
              </TableRow>
            ))}
            {!rows.length && (
              <TableRow>
                <TableCell colSpan={5} className="h-24 text-center">
                  No results.
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </div>
      <Pager page={current} pages={pages} onPage={setPage} />
    </div>
  );
};
