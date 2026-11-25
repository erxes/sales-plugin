import { useAtom } from 'jotai';
import { Button } from '@/components/ui/button';
import { useConfig } from '@/hooks/useConfig';
import { cn } from '@/lib/utils';
import { toggleRemainderAtom } from '@/store/ui.store';

/** Shows only the products with stock left, when the POS keeps stock. */
export const ToggleRemainder = () => {
  const { config } = useConfig();
  const [toggleRemainder, setToggleRemainder] = useAtom(toggleRemainderAtom);

  if (!config.pos.showRemainder || !config.pos.saveRemainder) return null;

  return (
    <Button
      variant={toggleRemainder ? undefined : 'outline'}
      aria-pressed={toggleRemainder}
      className={cn(
        'h-11 rounded-lg whitespace-nowrap font-semibold',
        !toggleRemainder && 'bg-background',
      )}
      onClick={() => setToggleRemainder(!toggleRemainder)}
    >
      Үлдэгдэлтэй
    </Button>
  );
};
