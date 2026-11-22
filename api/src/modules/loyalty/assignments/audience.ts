import { passCoreError } from '@erxes/plugin-sdk';
import { ORPCError } from '@orpc/server';
import { z } from 'zod';
import { core } from '#/core.ts';
import type { Reach } from './schemas.ts';

// Who an assignment reaches, a page at a time: the members of a shared view in core, as core
// lists them now, or the owners picked by hand. Asked outside any transaction.

/** Owners one batch takes: the most core lists at once. */
const BATCH = 100;

/** Owners a preview names. */
const SAMPLE = 5;

/** A segment's owners: core's customers or companies. */
type SegmentOwner = 'customer' | 'company';

interface Reached {
  ownerType: 'customer' | 'company' | 'user';
  audience: 'segment' | 'owners';
  segmentId: string | null;
  ownerIds: string[];
}

/** One page of an audience, and where the next starts; null after the last. */
export interface AudiencePage {
  ownerIds: string[];
  next: string | null;
  /** How many the audience reaches; core counts a segment on its first page only. */
  count: number | null;
  capped: boolean;
}

const refuse = (message: string) => new ORPCError('BAD_REQUEST', { message });

/** The shared view a segment names, as core keeps it now: its filter and search. */
const segmentView = async (orgId: string, ownerType: SegmentOwner, segmentId: string) => {
  const { data } = await core
    .forOrg(orgId)
    .views.list({ recordType: ownerType })
    .catch(passCoreError('segments'));

  const view = data.find((each) => each.id === segmentId);

  if (!view) throw refuse('The segment is no longer shared in Contacts');

  return view;
};

interface CorePage {
  data: { id: string }[];
  pageInfo: { hasNextPage: boolean; endCursor: string | null };
  totalCount?: number;
  totalCapped?: boolean;
}

const pageOf = (page: CorePage): AudiencePage => ({
  ownerIds: page.data.map((row) => row.id),
  next: page.pageInfo.hasNextPage ? page.pageInfo.endCursor : null,
  count: page.totalCount ?? null,
  capped: page.totalCapped ?? false,
});

/** A page of a segment's members, after `cursor`. */
const segmentPage = async (
  orgId: string,
  ownerType: SegmentOwner,
  segmentId: string,
  cursor: string | null,
  limit: number,
) => {
  const view = await segmentView(orgId, ownerType, segmentId);
  const client = core.forOrg(orgId);

  const query = {
    limit,
    ...(cursor && { cursor }),
    ...(view.filter && { filter: JSON.stringify(view.filter) }),
    ...(view.search && { search: view.search }),
  };

  return ownerType === 'customer'
    ? pageOf(await client.customers.list(query).catch(passCoreError('customers')))
    : pageOf(await client.companies.list(query).catch(passCoreError('companies')));
};

/** Where a page of picked owners starts: their place in the list. */
const Offset = z.coerce.number().int().min(0);

const pickedPage = (ownerIds: string[], cursor: string | null, limit: number): AudiencePage => {
  // A cursor that is not a place (the list was edited mid-run) starts over: awarded owners are skipped.
  const start = (cursor === null ? undefined : Offset.safeParse(cursor).data) ?? 0;
  const end = start + limit;

  return {
    ownerIds: ownerIds.slice(start, end),
    next: end < ownerIds.length ? String(end) : null,
    count: ownerIds.length,
    capped: false,
  };
};

/** The page of the audience that starts at `cursor` (null: the first). */
export const audiencePage = async (
  orgId: string,
  reached: Reached,
  cursor: string | null,
  limit = BATCH,
): Promise<AudiencePage> => {
  if (reached.audience === 'owners') return pickedPage(reached.ownerIds, cursor, limit);

  if (reached.ownerType === 'user' || !reached.segmentId) {
    throw refuse('Only customers and companies come in segments');
  }

  return segmentPage(orgId, reached.ownerType, reached.segmentId, cursor, limit);
};

/** How many owners the audience reaches now, and the first few. */
export const reachOf = async (orgId: string, reached: Reached): Promise<Reach> => {
  const page = await audiencePage(orgId, reached, null, SAMPLE);

  // The first page: core counts it.
  return {
    count: page.count ?? page.ownerIds.length,
    capped: page.capped,
    ownerIds: page.ownerIds,
  };
};
