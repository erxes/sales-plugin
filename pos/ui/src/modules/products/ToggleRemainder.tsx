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
      size="sm"
      className={cn('my-2 whitespace-nowrap font-bold', !toggleRemainder && ' text-black/75')}
      onClick={() => setToggleRemainder(!toggleRemainder)}
    >
      Үлд
    </Button>
  );
};
