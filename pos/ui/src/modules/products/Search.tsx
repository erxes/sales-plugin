import { useAtom } from 'jotai';
import { SearchIcon, XIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { searchAtom } from '@/store/ui.store';

/** Searches the menu by name, code or barcode. */
export const Search = () => {
  const [search, setSearch] = useAtom(searchAtom);

  return (
    <div className="relative flex w-full max-w-sm flex-none items-center">
      <SearchIcon className="absolute left-3 size-4 text-muted-foreground" aria-hidden />
      <Input
        className="h-11 rounded-lg bg-background pl-9 pr-9 text-base"
        placeholder="Нэр, код эсвэл баркодоор хайх"
        aria-label="Бараа хайх"
        value={search}
        onChange={(event) => setSearch(event.target.value)}
      />
      {Boolean(search) && (
        <Button
          variant="ghost"
          size="icon"
          aria-label="Цэвэрлэх"
          className="absolute right-1 size-9"
          onClick={() => setSearch('')}
        >
          <XIcon className="h-4 w-4" />
        </Button>
      )}
    </div>
  );
};
