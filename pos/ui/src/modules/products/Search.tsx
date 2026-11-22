import { useAtom } from 'jotai';
import { SearchIcon, XIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { searchAtom } from '@/store/ui.store';

/** Searches the menu by name, code or barcode. */
export const Search = () => {
  const [search, setSearch] = useAtom(searchAtom);

  return (
    <div className="relative mr-2 flex w-60 flex-none items-center">
      <SearchIcon className="absolute left-2 h-4 w-4 text-black/50" />
      <Input
        className="pl-8 pr-8"
        placeholder="Бараа хайх"
        aria-label="Бараа хайх"
        value={search}
        onChange={(event) => setSearch(event.target.value)}
      />
      {Boolean(search) && (
        <Button
          variant="ghost"
          size="icon"
          aria-label="Цэвэрлэх"
          className="absolute right-0 h-8 w-8"
          onClick={() => setSearch('')}
        >
          <XIcon className="h-4 w-4" />
        </Button>
      )}
    </div>
  );
};
