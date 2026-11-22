import { HoverCard, HoverCardContent, HoverCardTrigger } from '@/components/ui/hover-card';

/** A product's stock as the hub keeps it. */
export interface Kept {
  remainder: number;
  places: { account: string; location: string; remainder: number }[];
}

/** A product's stock after its price, `/ 5/`; by location on hover when it is in several. */
export const Remainder = ({ kept }: { kept: Kept | undefined }) => {
  if (!kept) return null;

  if (kept.places.length < 2) return <span>{`/ ${kept.remainder}/`}</span>;

  return (
    <HoverCard>
      <HoverCardTrigger>{`/${kept.remainder}/`}</HoverCardTrigger>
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
