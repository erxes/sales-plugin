import { HoverCard, HoverCardContent, HoverCardTrigger } from '@/components/ui/hover-card';

/** A product's stock as the hub keeps it. */
export interface Kept {
  remainder: number;
  places: { account: string; location: string; remainder: number }[];
}

const stockClass = (remainder: number) =>
  remainder > 0
    ? 'rounded-md bg-muted px-1.5 py-0.5 text-xs font-semibold text-muted-foreground tabular-nums'
    : 'rounded-md bg-destructive/10 px-1.5 py-0.5 text-xs font-semibold text-destructive tabular-nums';

/** A product's stock beside its price, `18 ш`; by location on hover when it is in several. */
export const Remainder = ({ kept }: { kept: Kept | undefined }) => {
  if (!kept) return null;

  const text = `${kept.remainder} ш`;

  if (kept.places.length < 2) {
    return (
      <span className={stockClass(kept.remainder)} title="Үлдэгдэл">
        {text}
      </span>
    );
  }

  return (
    <HoverCard>
      <HoverCardTrigger className={stockClass(kept.remainder)}>{text}</HoverCardTrigger>
      <HoverCardContent className="w-48">
        <div className="flex flex-col border border-b-0">
          {kept.places.map(({ location, remainder }) => (
            <div key={location} className="flex items-center border-b font-semibold">
              <span className="flex-1 border-r p-1 text-left text-neutral-600">{location}</span>
              <span className="flex-1 p-1 text-right ">{remainder}</span>
            </div>
          ))}
        </div>
      </HoverCardContent>
    </HoverCard>
  );
};
