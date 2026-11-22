import { AspectRatio } from '@/components/ui/aspect-ratio';
import { Button } from '@/components/ui/button';

const KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0', 'CE', 'C'];

/** The on-screen keypad: digits, CE takes the last off, C clears. */
export const Keys = ({ value, onChange }: { value: string; onChange: (value: string) => void }) => (
  <div className="grid grid-cols-4 gap-2 max-w-md mx-auto py-0">
    {KEYS.map((key) => (
      <AspectRatio ratio={0.9} key={key}>
        <Button
          onClick={() =>
            onChange(
              key === 'C'
                ? ''
                : key === 'CE'
                  ? value.slice(0, -1)
                  : `${value}${key}`.replace(/^0+(?=\d)/, ''),
            )
          }
          className="h-full w-full rounded-full text-base font-black hover:bg-secondary/10 hover:text-white"
          variant="outline"
        >
          {key}
        </Button>
      </AspectRatio>
    ))}
  </div>
);
