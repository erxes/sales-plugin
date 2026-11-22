import { useAtomValue, useSetAtom } from 'jotai';
import { CheckIcon, ChevronsUpDown } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import {
  Command,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from '@/components/ui/command';
import { Label } from '@/components/ui/label';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { cn } from '@/lib/utils';
import { configsAtom, currentPosIdAtom } from '@/store/config.store';
import { posIdAtom } from '@/store/session.store';

/** Picks the device's POS when the hub sells for more than one. */
export const ChooseConfig = () => {
  const [open, setOpen] = useState(false);
  const configs = useAtomValue(configsAtom) ?? [];
  const posId = useAtomValue(currentPosIdAtom);
  const setPosId = useSetAtom(posIdAtom);

  if (configs.length < 2) return null;

  const selected = configs.find((conf) => conf.id === posId);

  return (
    <div className="mb-3 space-y-1">
      <Label className="block">Choose pos</Label>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <Button
            variant="outline"
            role="combobox"
            aria-expanded={open}
            className="w-full justify-between"
          >
            {selected?.name || 'Посоо сонгоно уу...'}
            <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
          </Button>
        </PopoverTrigger>
        <PopoverContent className="w-screen max-w-sm p-0">
          <Command>
            <CommandInput placeholder="Пос хайх..." className="h-9" />
            <CommandList>
              <CommandGroup>
                {configs.map((conf) => (
                  <CommandItem
                    key={conf.id}
                    value={`${conf.id}_${conf.name}`}
                    onSelect={() => {
                      setOpen(false);
                      setPosId(conf.id);
                    }}
                  >
                    <CheckIcon
                      className={cn(
                        'mr-2 h-4 w-4',
                        conf.id === posId ? 'opacity-100' : 'opacity-0',
                      )}
                    />
                    {conf.name}
                  </CommandItem>
                ))}
              </CommandGroup>
            </CommandList>
          </Command>
        </PopoverContent>
      </Popover>
    </div>
  );
};
