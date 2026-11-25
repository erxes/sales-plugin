import { DeleteIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

const KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'C', '0', 'CE'];

const LABELS: Record<string, string> = { C: 'Бүгдийг арилгах', CE: 'Сүүлийн цифрийг арилгах' };

/** The on-screen keypad: digits, CE takes the last off, C clears. */
export const Keys = ({ value, onChange }: { value: string; onChange: (value: string) => void }) => (
  <div className="grid w-full grid-cols-3 gap-2">
    {KEYS.map((key) => (
      <Button
        key={key}
        aria-label={LABELS[key] ?? key}
        onClick={() =>
          onChange(
            key === 'C'
              ? ''
              : key === 'CE'
                ? value.slice(0, -1)
                : `${value}${key}`.replace(/^0+(?=\d)/, ''),
          )
        }
        className={cn(
          'h-14 rounded-xl text-xl font-bold tabular-nums active:scale-[0.97]',
          key === 'C' || key === 'CE' ? 'text-muted-foreground' : '',
        )}
        variant="outline"
      >
        {key === 'CE' ? <DeleteIcon className="size-5" aria-hidden /> : key}
      </Button>
    ))}
  </div>
);
