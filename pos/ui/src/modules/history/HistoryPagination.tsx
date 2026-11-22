import {
  ChevronLeftIcon,
  ChevronRightIcon,
  ChevronsLeftIcon,
  ChevronsRightIcon,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';

const PAGE_SIZES = [10, 20, 30, 40, 50];

const PageButton = ({
  label,
  hidden,
  disabled,
  onClick,
  children,
}: {
  label: string;
  hidden?: boolean;
  disabled: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) => (
  <Button
    variant="outline"
    className={hidden ? 'hidden h-8 w-8 p-0 lg:flex' : 'h-8 w-8 p-0'}
    disabled={disabled}
    onClick={onClick}
  >
    <span className="sr-only">{label}</span>
    {children}
  </Button>
);

/** How many a page holds, which page it is of how many, and the buttons between them. */
export const HistoryPagination = ({
  total,
  page,
  perPage,
  loading,
  onPage,
}: {
  total: number;
  page: number;
  perPage: number;
  loading: boolean;
  onPage: (page: number, perPage: number) => void;
}) => {
  const pages = Math.ceil(total / perPage);

  return (
    <div className="flex items-center justify-end gap-4 p-4">
      <Select
        value={String(perPage)}
        onValueChange={(value) =>
          onPage(page > Math.ceil(total / Number(value)) ? 1 : page, Number(value))
        }
        disabled={loading}
      >
        <SelectTrigger className="h-8 w-[70px]">
          <SelectValue />
        </SelectTrigger>
        <SelectContent side="top">
          {PAGE_SIZES.map((size) => (
            <SelectItem key={size} value={String(size)}>
              {size}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <div>
        Хуудас: {page}/{pages}
      </div>
      <div className="flex items-center space-x-2">
        <PageButton
          label="Go to first page"
          hidden
          disabled={page === 1 || loading}
          onClick={() => onPage(1, perPage)}
        >
          <ChevronsLeftIcon className="h-4 w-4" />
        </PageButton>
        <PageButton
          label="Go to previous page"
          disabled={page === 1 || loading}
          onClick={() => onPage(page - 1, perPage)}
        >
          <ChevronLeftIcon className="h-4 w-4" />
        </PageButton>
        <PageButton
          label="Go to next page"
          disabled={page >= pages || loading}
          onClick={() => onPage(page + 1, perPage)}
        >
          <ChevronRightIcon className="h-4 w-4" />
        </PageButton>
        <PageButton
          label="Go to last page"
          hidden
          disabled={page >= pages || loading}
          onClick={() => onPage(pages, perPage)}
        >
          <ChevronsRightIcon className="h-4 w-4" />
        </PageButton>
      </div>
    </div>
  );
};
