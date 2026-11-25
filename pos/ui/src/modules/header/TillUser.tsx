import { useAtomValue } from 'jotai';
import { configAtom, userLabelAtom } from '@/store/config.store';

/** Who sells at this till, and which POS it is: what a manager checks at a glance. */
export const TillUser = () => {
  const label = useAtomValue(userLabelAtom);
  const config = useAtomValue(configAtom);

  const initials = label
    .split(/[\s@.]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase())
    .join('');

  if (!label) return null;

  return (
    <div className="hidden items-center gap-2 md:flex">
      <span
        className="flex size-9 items-center justify-center rounded-full bg-primary/10 text-xs font-bold text-primary"
        aria-hidden
      >
        {initials}
      </span>
      <div className="max-w-40 leading-tight">
        <p className="truncate text-sm font-semibold">{label}</p>
        {config && <p className="truncate text-xs text-muted-foreground">{config.pos.name}</p>}
      </div>
    </div>
  );
};
