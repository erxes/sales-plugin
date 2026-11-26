import { useEffect, useId, useRef, type ReactNode } from 'react';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { cn } from '@/lib/utils';
import { getYears, MONTHS } from './dateTokens';

const itemLabel = (item: string) => {
  const month = MONTHS.indexOf(item);

  if (month > -1) return `${month + 1}-р сар`;

  if (item.startsWith('quarter')) return `${item.split('-')[1]}-р улирал`;

  if (item.startsWith('half')) return `${item.split('-')[1]}-р хагас`;

  return item;
};

const RadioItem = ({
  id,
  value,
  children,
  checked,
}: {
  id: string;
  value: string;
  children: ReactNode;
  checked: boolean;
}) => {
  const ref = useRef<HTMLLabelElement>(null);

  // The picked period scrolls into view once the dialog has opened.
  useEffect(() => {
    if (!checked) return;

    const timer = setTimeout(() => {
      ref.current?.scrollIntoView({ behavior: 'instant', block: 'center' });
    }, 100);

    return () => clearTimeout(timer);
  }, [checked]);

  return (
    <label
      ref={ref}
      htmlFor={`${id}-${value}`}
      className={cn(
        'relative inline-flex h-8 cursor-pointer items-center justify-center rounded bg-accent px-3 text-[13px] font-medium transition-colors hover:bg-border has-focus-visible:outline-2 has-focus-visible:outline-ring/70 has-focus-visible:outline-solid',
        checked && 'bg-primary text-primary-foreground hover:bg-primary',
      )}
    >
      <RadioGroupItem value={value} id={`${id}-${value}`} className="sr-only" />
      {children}
    </label>
  );
};

/** Each year's months, quarters or halves (`items`), or the years alone without them. */
export const DateFilterRadioGroup = ({
  items,
  className,
  value,
  onValueChange,
}: {
  items?: string[];
  className: string;
  value: string | null;
  onValueChange: (value: string) => void;
}) => {
  const id = useId();

  return (
    <RadioGroup asChild value={value ?? ''} onValueChange={onValueChange}>
      <fieldset className={cn('w-full gap-6 px-6 pb-6', className)}>
        {getYears(7, 5).map((year) =>
          items ? (
            <div className="flex flex-col gap-3" key={year}>
              <legend className="text-sm font-semibold leading-none">{year}</legend>
              <div
                className={cn(
                  'grid gap-1',
                  items.length === 12 && 'grid-cols-3',
                  items.length === 2 && 'grid-cols-2',
                  items.length === 4 && 'grid-cols-4',
                )}
              >
                {items.map((item) => (
                  <RadioItem
                    id={id}
                    key={item}
                    value={`${year}-${item}`}
                    checked={value === `${year}-${item}`}
                  >
                    {itemLabel(item)}
                  </RadioItem>
                ))}
              </div>
            </div>
          ) : (
            <RadioItem id={id} key={year} value={`${year}-y`} checked={value === `${year}-y`}>
              {year}
            </RadioItem>
          ),
        )}
      </fieldset>
    </RadioGroup>
  );
};
