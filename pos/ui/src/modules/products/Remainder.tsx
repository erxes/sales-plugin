import { Badge, HoverCard } from 'erxes-ui';
import type { ReactNode } from 'react';

export interface Kept {
  remainder: number;
  places: { account: string; location: string; remainder: number }[];
}

const PlacesCard = ({ kept, children }: { kept: Kept; children: ReactNode }) => (
  <HoverCard>
    {children}
    <HoverCard.Content className="w-48">
      <div className="flex flex-col divide-y text-xs">
        {kept.places.map(({ location, remainder }) => (
          <div key={location} className="flex items-center justify-between gap-2 py-1.5">
            <span className="truncate text-muted-foreground">{location}</span>
            <span className="font-medium tabular-nums">{remainder}</span>
          </div>
        ))}
      </div>
    </HoverCard.Content>
  </HoverCard>
);

export const Remainder = ({ kept }: { kept: Kept | undefined }) => {
  if (!kept) return null;

  if (kept.places.length < 2)
    return (
      <Badge variant="muted" size="sm" className="tabular-nums">
        {kept.remainder}
      </Badge>
    );

  return (
    <PlacesCard kept={kept}>
      <HoverCard.Trigger
        render={<Badge variant="muted" size="sm" className="relative z-10 tabular-nums" />}
      >
        {kept.remainder}
      </HoverCard.Trigger>
    </PlacesCard>
  );
};
