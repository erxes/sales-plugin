import { useMutation, useQuery } from '@tanstack/react-query';
import { useAtom, useSetAtom } from 'jotai';
import { Building2Icon, UserIcon, UserPlusIcon, XIcon } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { ScrollArea } from '@/components/ui/scroll-area';
import { onError } from '@/components/ui/use-toast';
import { orpc } from '@/lib/orpc';
import { cn } from '@/lib/utils';
import { cartChangedAtom } from '@/store/cart.store';
import { type Buyer, buyerAtom } from '@/store/order.store';

const NewCustomer = ({ onAdded }: { onAdded: (buyer: Buyer) => void }) => {
  const [firstName, setFirstName] = useState('');
  const [phone, setPhone] = useState('');

  const create = useMutation(
    orpc.buyers.create.mutationOptions({
      onSuccess: (buyer) => onAdded(buyer),
      onError: ({ message }) => onError(message),
    }),
  );

  return (
    <div className="grid grid-cols-2 gap-2 border-t pt-3">
      <div className="space-y-1">
        <Label htmlFor="buyer-name">Нэр</Label>
        <Input
          id="buyer-name"
          value={firstName}
          onChange={(event) => setFirstName(event.target.value)}
        />
      </div>
      <div className="space-y-1">
        <Label htmlFor="buyer-phone">Утас</Label>
        <Input
          id="buyer-phone"
          inputMode="tel"
          value={phone}
          onChange={(event) => setPhone(event.target.value)}
        />
      </div>
      <Button
        className="col-span-2"
        disabled={!firstName.trim() || !phone.trim()}
        loading={create.isPending}
        onClick={() => create.mutate({ firstName, primaryPhone: phone })}
      >
        <UserPlusIcon className="mr-2 h-4 w-4" />
        Харилцагч нэмэх
      </Button>
    </div>
  );
};

/** Finds the buyer among erxes' customers or companies (online), or adds a customer. */
const BuyerSearch = ({ onPick }: { onPick: (buyer: Buyer) => void }) => {
  const [kind, setKind] = useState<Buyer['kind']>('customer');
  const [search, setSearch] = useState('');
  const term = search.trim();

  const { data, error, isFetching } = useQuery({
    ...orpc.buyers.search.queryOptions({ input: { kind, search: term } }),
    enabled: term.length >= 2,
    retry: false,
  });

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-2">
        {(['customer', 'company'] as const).map((one) => (
          <Button
            key={one}
            variant={kind === one ? 'default' : 'outline'}
            onClick={() => setKind(one)}
          >
            {one === 'customer' ? 'Хувь хүн' : 'Байгууллага'}
          </Button>
        ))}
      </div>
      <Input
        autoFocus
        placeholder="Нэр, утас, имэйл эсвэл код"
        aria-label="Харилцагч хайх"
        value={search}
        onChange={(event) => setSearch(event.target.value)}
      />
      {error && <p className="text-sm text-destructive">{error.message}</p>}
      <ScrollArea className="max-h-64">
        {(data ?? []).map((buyer) => (
          <button
            type="button"
            key={buyer.id}
            className="flex w-full items-center justify-between rounded-md px-2 py-2 text-left text-sm hover:bg-neutral-100"
            onClick={() => onPick(buyer)}
          >
            <span className="font-semibold">{buyer.name}</span>
            <span className="text-black/60">{buyer.phone ?? buyer.email ?? buyer.code}</span>
          </button>
        ))}
        {term.length >= 2 && !isFetching && !error && !data?.length && (
          <p className="py-2 text-sm text-black/60">Олдсонгүй</p>
        )}
      </ScrollArea>
      {kind === 'customer' && <NewCustomer onAdded={onPick} />}
    </div>
  );
};

/** The order's buyer above the cart: who it is, or a button to pick one. */
export const BuyerPicker = () => {
  const [buyer, setBuyer] = useAtom(buyerAtom);
  const setChanged = useSetAtom(cartChangedAtom);
  const [open, setOpen] = useState(false);
  const Icon = buyer?.kind === 'company' ? Building2Icon : UserIcon;

  const choose = (next: Buyer | null) => {
    setBuyer(next && { id: next.id, kind: next.kind, name: next.name, code: next.code });
    setChanged(true);
    setOpen(false);
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <div className="flex items-center gap-2 px-4 pt-4 pb-3">
        <DialogTrigger asChild>
          <Button
            variant="outline"
            className={cn('flex-auto justify-start', buyer && 'font-semibold')}
          >
            <Icon className="mr-2 h-4 w-4" />
            {buyer?.name || 'Харилцагч сонгох'}
          </Button>
        </DialogTrigger>
        {buyer && (
          <Button
            variant="ghost"
            size="icon"
            aria-label="Харилцагч хасах"
            onClick={() => choose(null)}
          >
            <XIcon className="h-4 w-4" />
          </Button>
        )}
      </div>
      <DialogContent>
        <DialogTitle>Харилцагч</DialogTitle>
        {open && <BuyerSearch onPick={choose} />}
      </DialogContent>
    </Dialog>
  );
};
