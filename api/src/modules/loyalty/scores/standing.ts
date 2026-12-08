import type { LoyaltyEntry } from '@erxes/core-contract';
import { passCoreError } from '@erxes/plugin-sdk';
import { ORPCError } from '@orpc/server';
import { and, eq, ne, sql } from 'drizzle-orm';
import { z } from 'zod';
import { PLUGIN } from '#/config.ts';
import { core, TIMELINE_OF } from '#/core.ts';
import { type Tx, withOrg } from '#/db/client.ts';
import { type EventInput, publishEvent } from '#/db/core-functions.ts';
import { loyaltySalePoints, type SaleTarget } from '#/db/schema/loyalty.ts';
import { LOYALTY_EVENTS } from '#/loyalty-manifest.ts';
import { logger } from '#/logger.ts';
import { columnsOf, inSequence } from '#/modules/shared.ts';
import { paymentTypesOf } from './purchases.ts';

// What a deal or POS order stands for in core. Sales keeps what it should stand at, per kind,
// campaign or programme, and owner (`loyaltySalePoints`); core keeps what it does, in the entries
// that name the record. `settle` makes core match by writing the difference. Each write is the
// nth of its slot (the record, earn or spend, the campaign or programme), keyed
// `<record>:<kind>:<ref>:<n>`: a retry repeats nothing, and a write whose answer was lost counts
// the next time, as core lists it. A payment core refuses shows on the record's timeline.

export interface Target {
  targetType: SaleTarget;
  targetId: string;
}

const s = loyaltySalePoints;

const columns = columnsOf(s);

/** One record's points at a time: a settle, or a save paying with points. */
export const lockPoints = (tx: Tx, target: Target) =>
  tx.execute(
    sql`select pg_advisory_xact_lock(hashtextextended(${`sales.loyalty:${target.targetType}:${target.targetId}`}, 0))`,
  );

/**
 * Runs `work` under the record's lock, on the transaction that holds it. When `work` fails part
 * way (core out of reach), what it kept before stays, and the failure is thrown once that commits.
 */
export const underPointsLock = async <T>(
  orgId: string,
  target: Target,
  work: (tx: Tx) => Promise<T>,
) => {
  const outcome = await withOrg(orgId, async (tx) => {
    await lockPoints(tx, target);

    try {
      return { done: true as const, value: await work(tx) };
    } catch (error) {
      return { done: false as const, error };
    }
  });

  if (!outcome.done) throw outcome.error;

  return outcome.value;
};

/** What the record should stand at, row by row, always in the same order. */
export const rowsOf = (tx: Tx, target: Target) =>
  tx
    .select(columns)
    .from(s)
    .where(and(eq(s.targetType, target.targetType), eq(s.targetId, target.targetId)))
    .orderBy(s.kind, s.ref, s.ownerType, s.ownerId);

export type PointsRow = Awaited<ReturnType<typeof rowsOf>>[number];

/** A row's place: its kind, campaign or programme, and owner. */
export type RowKey = Pick<PointsRow, 'kind' | 'ref' | 'ownerType' | 'ownerId'>;

type RowValues = Partial<Pick<PointsRow, 'points' | 'amount' | 'basis' | 'tier'>> &
  Pick<PointsRow, 'programId'>;

/** Keeps what the record should stand at for `key`. */
export const keepRow = (tx: Tx, orgId: string, target: Target, key: RowKey, values: RowValues) =>
  tx
    .insert(s)
    .values({ orgId, ...target, ...key, ...values })
    .onConflictDoUpdate({
      target: [s.orgId, s.targetType, s.targetId, s.kind, s.ref, s.ownerType, s.ownerId],
      set: { ...values, updatedAt: new Date() },
    });

type Entry = z.output<typeof LoyaltyEntry>;

/** The record's key prefix: every key sales gives its writes starts with it. */
const prefixOf = (target: Target) => `${target.targetType}:${target.targetId}:`;

const slotOf = (target: Target, row: Pick<PointsRow, 'kind' | 'ref'>) =>
  `${prefixOf(target)}${row.kind}:${row.ref}`;

/** Every entry sales wrote for the record in core, newest first. */
const entriesOf = async (orgId: string, target: Target) => {
  const loyalty = core.forOrg(orgId).loyalty;
  const prefix = prefixOf(target);

  const read = async (cursor: string | null): Promise<Entry[]> => {
    const page = await loyalty
      .entries({ ...target, limit: 100, ...(cursor && { cursor }) })
      .catch(passCoreError('loyalty'));

    const { hasNextPage, endCursor } = page.pageInfo;

    return [...page.data, ...(hasNextPage && endCursor ? await read(endCursor) : [])];
  };

  return (await read(null)).filter(
    (entry) => entry.source === PLUGIN && entry.dedupeKey?.startsWith(prefix),
  );
};

/** An earn or a spend of the record, with the points of it that still stand. */
interface Written {
  key: string;
  programId: string;
  ownerType: Entry['ownerType'];
  ownerId: string;
  left: number;
}

/** A slot as core has it: its writes so far, and its earns or spends, oldest first. */
interface Slot {
  last: number;
  written: Written[];
}

const slotName = (key: string) => key.slice(0, key.lastIndexOf(':'));

const numberOf = (key: string) => Number(key.slice(key.lastIndexOf(':') + 1)) || 0;

/** The record's slots in core, from its entries. */
const slotsOf = (entries: Entry[]) => {
  const reversed = new Map<string, number>();

  for (const entry of entries) {
    if (entry.kind === 'reverse' && entry.reversesId) {
      const before = reversed.get(entry.reversesId) ?? 0;

      reversed.set(entry.reversesId, before + Math.abs(entry.amount));
    }
  }

  const slots = new Map<string, Slot>();

  for (const entry of entries.toReversed()) {
    const key = entry.dedupeKey ?? '';
    const slot = slots.get(slotName(key)) ?? { last: 0, written: [] };

    slot.last = Math.max(slot.last, numberOf(key));

    if (entry.kind === 'earn' || entry.kind === 'spend') {
      slot.written.push({
        key,
        programId: entry.programId,
        ownerType: entry.ownerType,
        ownerId: entry.ownerId,
        left: Math.abs(entry.amount) - (reversed.get(entry.id) ?? 0),
      });
    }

    slots.set(slotName(key), slot);
  }

  return slots;
};

/** One write that moves core toward the rows. */
type Write =
  | {
      kind: 'earn' | 'spend';
      key: string;
      programId: string;
      ownerType: Entry['ownerType'];
      ownerId: string;
      points: number;
    }
  | { kind: 'reverse'; of: 'earn' | 'spend'; key: string; reverses: string; points: number };

const groupOf = (programId: string, ownerType: string, ownerId: string) =>
  `${programId}:${ownerType}:${ownerId}`;

/** Points a decrease takes back, from the latest writes that still stand. */
const takeBack = (written: Written[], points: number) => {
  const taken: { key: string; points: number }[] = [];
  let left = points;

  for (const write of written.toReversed()) {
    if (left <= 0) break;

    const part = Math.min(write.left, left);

    if (part > 0) taken.push({ key: write.key, points: part });

    left -= part;
  }

  return taken;
};

/**
 * The writes that bring one slot from what stands to what its rows want. Increases are what the
 * rows want more of; decreases reverse the latest writes first.
 */
const slotWrites = (name: string, kind: 'earn' | 'spend', wanted: PointsRow[], slot: Slot) => {
  const standing = new Map<string, Written[]>();

  for (const write of slot.written) {
    const group = groupOf(write.programId, write.ownerType, write.ownerId);

    standing.set(group, [...(standing.get(group) ?? []), write]);
  }

  const wants = new Map(
    wanted.map((row) => [groupOf(row.programId, row.ownerType, row.ownerId), row]),
  );

  let next = slot.last;
  const key = () => `${name}:${(next += 1)}`;

  const groups = [...new Set([...standing.keys(), ...wants.keys()])];

  return groups.flatMap((group): Write[] => {
    const written = standing.get(group) ?? [];
    const row = wants.get(group);
    const stands = written.reduce((sum, write) => sum + write.left, 0);
    const points = row?.points ?? 0;

    if (points > stands && row) {
      const { programId, ownerType, ownerId } = row;

      return [{ kind, key: key(), programId, ownerType, ownerId, points: points - stands }];
    }

    return takeBack(written, stands - points).map((part) => ({
      kind: 'reverse' as const,
      of: kind,
      key: key(),
      reverses: part.key,
      points: part.points,
    }));
  });
};

/**
 * Payments first, then earnings: a record never pays with what it earns itself. In each, what a
 * slot takes goes before what it gives back, which a refusal of the first holds back (`settle`).
 * Earnings taken back come last: they never fail, at worst leaving debt.
 */
const rank = (write: Write) => {
  if (write.kind === 'reverse') return write.of === 'spend' ? 1 : 3;

  return write.kind === 'spend' ? 0 : 2;
};

/**
 * Where a write goes in its rank: payments in the order the record's pipeline or POS lists their
 * types, so a save paying from two programmes always tries them in that order; the rest after.
 */
const placesOf = async (tx: Tx, target: Target) => {
  const payments = (await paymentTypesOf(tx, target)).flatMap((type) =>
    type.programId ? [slotOf(target, { kind: 'spend', ref: type.programId })] : [],
  );

  return (write: Write) => {
    const place = payments.indexOf(slotName(write.key));

    return place < 0 ? payments.length : place;
  };
};

/** Core said no to this write (a 4xx): the rows keep what they want. */
const refusal = (error: unknown) =>
  error instanceof ORPCError && error.status >= 400 && error.status < 500 ? error : null;

const Insufficient = z.object({ available: z.number() });

/** Core's refusal, in words a member acts on. */
export const refusalOf = <T>(error: T) => {
  if (!(error instanceof ORPCError) || error.code !== 'INSUFFICIENT_POINTS') return error;

  const data = Insufficient.safeParse(error.data);

  return new ORPCError('BAD_REQUEST', {
    message: `Not enough points: ${data.success ? String(data.data.available) : 'fewer'} available`,
  });
};

/**
 * A payment core refused, on the record's timeline and its owner's: the record stands paid with
 * points core never took, until a later restate takes them or a member changes how it was paid.
 */
const paymentRefused = (
  target: Target,
  write: Exclude<Write, { kind: 'reverse' }>,
  reason: string,
): EventInput => {
  const { key, programId, ownerType, ownerId, points } = write;

  return {
    type: LOYALTY_EVENTS.paymentRefused,
    subjectType: ownerType,
    subjectId: ownerId,
    entityType: TIMELINE_OF[target.targetType],
    entityId: target.targetId,
    summary: `Points payment of ${String(points)} points refused: ${reason}`,
    payload: { ...target, programId, ownerType, ownerId, points, reason },
    dedupeKey: `loyalty.payment_refused:${key}:${String(points)}`,
  };
};

const send = (orgId: string, target: Target, write: Write) => {
  const loyalty = core.forOrg(orgId).loyalty;

  const sent =
    write.kind === 'reverse'
      ? loyalty.reverse({ reverses: write.reverses, dedupeKey: write.key, points: write.points })
      : loyalty[write.kind]({
          programId: write.programId,
          ownerType: write.ownerType,
          ownerId: write.ownerId,
          points: write.points,
          dedupeKey: write.key,
          ...target,
        });

  return sent.catch(passCoreError('loyalty'));
};

/** The writes of one slot alone: what an automation earns under its campaign. */
export const ofSlot = (target: Target, row: Pick<PointsRow, 'kind' | 'ref'>) => (write: Write) =>
  slotName(write.key) === slotOf(target, row);

export interface SettleOptions {
  /** Only these writes: a save pays the increases of its payments before it commits. */
  only?: (write: Write) => boolean;
  /**
   * Throw core's refusal, rather than log it (a payment's also on the record's timeline) and leave
   * the rows wanting what they want.
   */
  strict?: boolean;
}

/**
 * Makes core match the record's rows, on `tx`, which holds the record's lock. A refusal is logged,
 * a payment's published, and the rest go on (`strict` throws it); core out of reach throws, so a
 * job runs it again.
 * What a slot would give back waits for what it takes: when core refuses that (a new owner short
 * of points, or one core merged away before sales heard), the points stay where they stand.
 * Rows at nothing that core holds nothing for are forgotten.
 */
export const settle = async (
  tx: Tx,
  orgId: string,
  target: Target,
  options: SettleOptions = {},
) => {
  const rows = (await rowsOf(tx, target)).filter((row) => row.kind !== 'tier');
  const slots = slotsOf(await entriesOf(orgId, target));
  const names = new Set([...slots.keys(), ...rows.map((row) => slotOf(target, row))]);
  const place = await placesOf(tx, target);

  const writes = [...names]
    .flatMap((name) => {
      const kind = name.slice(prefixOf(target).length).startsWith('spend:') ? 'spend' : 'earn';
      const wanted = rows.filter((row) => slotOf(target, row) === name);

      return slotWrites(name, kind, wanted, slots.get(name) ?? { last: 0, written: [] });
    })
    .filter((write) => options.only?.(write) ?? true)
    .toSorted((a, b) => rank(a) - rank(b) || place(a) - place(b));

  let refused = false;
  const held = new Set<string>();

  await inSequence(writes, async (write) => {
    const slot = slotName(write.key);

    if (write.kind === 'reverse' && held.has(slot)) {
      refused = true;

      return;
    }

    try {
      await send(orgId, target, write);
    } catch (error) {
      const why = refusal(error);

      if (!why || options.strict) throw error;

      refused = true;

      if (write.kind !== 'reverse') held.add(slot);

      logger.warn({ err: why, orgId, ...target, write }, 'core refused a record’s points');

      if (write.kind === 'spend') {
        await publishEvent(tx, paymentRefused(target, write, refusalOf(why).message));
      }
    }
  });

  if (!refused && !options.only) {
    await tx
      .delete(s)
      .where(
        and(
          eq(s.targetType, target.targetType),
          eq(s.targetId, target.targetId),
          ne(s.kind, 'tier'),
          eq(s.points, 0),
        ),
      );
  }
};
