import { useQuery } from '@tanstack/react-query';
import { Command as CommandPrimitive } from 'cmdk';
import { useAtom, useSetAtom } from 'jotai';
import { Building2Icon, CheckIcon, PlusIcon, UserCircleIcon, XIcon } from 'lucide-react';
import { useRef, useState } from 'react';
import { useDebounce } from 'use-debounce';
import { Button } from '@/components/ui/button';
import { Command, CommandGroup, CommandItem, CommandList } from '@/components/ui/command';
import { useHotkey } from '@/hooks/useHotkey';
import { OFFLINE_HINT, useOnline } from '@/hooks/useSyncStatus';
import { orpc } from '@/lib/orpc';
import { cn } from '@/lib/utils';
import { cartChangedAtom } from '@/store/cart.store';
import { type Buyer, buyerAtom } from '@/store/order.store';
import { BuyerAdd } from './BuyerAdd';

type Kind = Buyer['kind'];

const KIND_LABELS: Record<Kind, string> = { customer: 'Хэрэглэгч', company: 'Байгууллага' };

/** The add row's value among the buyers' ids. */
const ADD = 'add';

/** The buyers matching the search, once the cashier pauses typing. */
const useBuyerSearch = (kind: Kind, query: string) => {
  const [term] = useDebounce(query.trim(), 300);

  const { data, error, isFetching } = useQuery({
    ...orpc.buyers.search.queryOptions({ input: { kind, search: term } }),
    enabled: term.length > 0,
    retry: false,
  });

  const searching = isFetching || term !== query.trim();

  return { buyers: term && !searching ? (data ?? []) : [], searching, error };
};

/**
 * The row Enter picks: the first match of each search, until the cashier moves to another. cmdk
 * would keep the add row it picked while the search ran.
 */
const useActiveRow = (rows: string, first: string) => {
  const [moved, setMoved] = useState({ rows: '', value: '' });

  return [
    moved.rows === rows ? moved.value : first,
    (value: string) => setMoved({ rows, value }),
  ] as const;
};

/** The search's matches under the field, and the row that adds a customer. */
const BuyerOptions = ({
  kind,
  query,
  search: { buyers, searching, error },
  pickedId,
  onPick,
  onAdd,
}: {
  kind: Kind;
  query: string;
  search: ReturnType<typeof useBuyerSearch>;
  pickedId?: string;
  onPick: (buyer: Buyer) => void;
  onAdd: () => void;
}) => {
  if (!query.trim() && kind === 'company') return null;

  return (
    // Keeps the focus in the field, so a click picks the row before the list closes.
    <CommandList
      className="absolute inset-x-0 top-full z-50 mt-1 rounded-md border bg-white shadow-md"
      onMouseDown={(event) => event.preventDefault()}
    >
      {query.trim() && (searching || !buyers.length) && (
        <p className={cn('py-6 text-center text-sm', error && !searching && 'text-destructive')}>
          {searching ? 'Хайж байна...' : (error?.message ?? `${KIND_LABELS[kind]} олдсонгүй`)}
        </p>
      )}
      {buyers.length > 0 && (
        <CommandGroup>
          {buyers.map((buyer) => (
            <CommandItem key={buyer.id} value={buyer.id} onSelect={() => onPick(buyer)}>
              <CheckIcon
                className={cn('mr-2 h-4 w-4', buyer.id === pickedId ? 'opacity-100' : 'opacity-0')}
              />
              <span className="font-semibold">{buyer.name}</span>
              <span className="ml-auto pl-2 text-black/60">
                {buyer.phone ?? buyer.email ?? buyer.code}
              </span>
            </CommandItem>
          ))}
        </CommandGroup>
      )}
      {kind === 'customer' && (
        <CommandGroup className={cn(query.trim() && 'border-t')}>
          <CommandItem value={ADD} onSelect={onAdd}>
            <PlusIcon className="mr-2 h-4 w-4" />
            Хэрэглэгч нэмэх
          </CommandItem>
        </CommandGroup>
      )}
    </CommandList>
  );
};

/** Switches the search between customers and companies, as the old till's type button. */
const KindSwitch = ({ kind, onSwitch }: { kind: Kind; onSwitch: () => void }) => (
  <Button
    variant="outline"
    className="px-2.5"
    aria-label="Хэрэглэгч, байгууллага солих"
    onClick={onSwitch}
  >
    {kind === 'company' ? (
      <Building2Icon className="h-5 w-5" />
    ) : (
      <UserCircleIcon className="h-5 w-5" />
    )}
  </Button>
);

/** The picked buyer's clear button, or the F9 hint while the field is empty. */
const FieldEnd = ({
  label,
  picked,
  hint,
  onClear,
}: {
  label: string;
  picked: boolean;
  hint: boolean;
  onClear: () => void;
}) => {
  if (picked)
    return (
      <Button
        variant="secondary"
        className="absolute top-1/2 right-2 h-5 w-5 -translate-y-1/2 rounded-full p-0.5"
        aria-label={`${label} хасах`}
        onClick={onClear}
      >
        <XIcon className="h-4 w-4" />
      </Button>
    );

  return hint ? (
    <kbd className="pointer-events-none absolute top-1/2 right-2 -translate-y-1/2 rounded-sm bg-neutral-200/70 px-1 text-xs">
      F9
    </kbd>
  ) : null;
};

/**
 * The order's buyer above the cart: the field searches erxes' customers or companies as the cashier
 * types, and shows who is picked; adding a customer opens a form. Both need erxes, so the field is
 * off while it doesn't answer; a buyer picked before stays.
 */
export const BuyerPicker = () => {
  const online = useOnline();
  const [buyer, setBuyer] = useAtom(buyerAtom);
  const setChanged = useSetAtom(cartChangedAtom);
  const [searchKind, setSearchKind] = useState<Kind>('customer');
  const [query, setQuery] = useState('');
  const [focused, setFocused] = useState(false);
  const [adding, setAdding] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const kind = buyer?.kind ?? searchKind;
  const label = KIND_LABELS[kind];
  const search = useBuyerSearch(kind, query);

  const [active, setActive] = useActiveRow(
    `${kind}:${search.buyers.map((one) => one.id).join()}`,
    search.buyers[0]?.id ?? ADD,
  );

  // F9 puts the cashier in the search, as in the old till.
  useHotkey('F9', () => input.current?.focus());

  const choose = (next: Buyer | null) => {
    setBuyer(next && { id: next.id, kind: next.kind, name: next.name, code: next.code });
    setChanged(true);
    setQuery('');
    setAdding(null);
    input.current?.blur();
  };

  const switchKind = () => {
    setSearchKind(kind === 'customer' ? 'company' : 'customer');

    if (buyer) choose(null);
  };

  return (
    <div className="flex items-center gap-1 px-4 pt-4 pb-3">
      <KindSwitch kind={kind} onSwitch={switchKind} />
      <div className="relative flex-auto">
        <Command
          label={`${label} хайх`}
          shouldFilter={false}
          value={active}
          onValueChange={setActive}
          className="h-auto overflow-visible"
        >
          <CommandPrimitive.Input
            ref={input}
            value={focused ? query : (buyer?.name ?? query)}
            onValueChange={setQuery}
            onFocus={() => setFocused(true)}
            onBlur={() => setFocused(false)}
            onKeyDown={(event) => event.key === 'Escape' && input.current?.blur()}
            placeholder={
              buyer?.name || (online ? `${label} хайх` : `${label} хайх боломжгүй: ${OFFLINE_HINT}`)
            }
            disabled={!online}
            className={cn(
              'flex h-10 w-full rounded-md border border-input bg-transparent px-3 py-2 pr-10 outline-hidden placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-60',
              buyer && !focused && 'font-semibold',
            )}
          />
          {focused && (
            <BuyerOptions
              kind={kind}
              query={query}
              search={search}
              pickedId={buyer?.id}
              onPick={(next) => choose(next.id === buyer?.id ? null : next)}
              onAdd={() => {
                setAdding(query);
                input.current?.blur();
              }}
            />
          )}
        </Command>
        <FieldEnd
          label={label}
          picked={Boolean(buyer)}
          hint={!focused && !query}
          onClear={() => choose(null)}
        />
      </div>
      <BuyerAdd search={adding} onAdded={choose} onClose={() => setAdding(null)} />
    </div>
  );
};
