import { ORPCError } from '@orpc/server';
import type { LoyaltyProgramSeed } from '@erxes/plugin-sdk/testing';
import { loyaltyDouble } from '@erxes/plugin-sdk/testing';

// Core's loyalty points in memory: the plugin SDK's double, which answers as core does (core runs
// the same scenarios against itself). `fakeCore` hands its clients to sales as the `sales` plugin.

export const loyalty = loyaltyDouble();

/** The organisations whose core is out of reach for loyalty. */
const away = new Set<string>();

/** Core's loyalty stops answering the organisation (true), or answers again (false). */
export const setLoyaltyDown = (orgId: string, down: boolean) => {
  if (down) away.add(orgId);
  else away.delete(orgId);
};

/** Every loyalty call while core is out of reach. */
const unavailable = () => Promise.reject(new ORPCError('SERVICE_UNAVAILABLE', { status: 503 }));

const AWAY = {
  loyalty: {
    balance: unavailable,
    entries: unavailable,
    earn: unavailable,
    spend: unavailable,
    reverse: unavailable,
    adjust: unavailable,
    setTier: unavailable,
  },
  loyaltyPrograms: {
    list: unavailable,
    create: unavailable,
    update: unavailable,
    archive: unavailable,
  },
};

/** The loyalty clients `core.forOrg(orgId)` gives sales: failing while core is away. */
export const loyaltyOf = (orgId: string) =>
  away.has(orgId) ? AWAY : loyalty.forOrg(orgId, { plugin: 'sales' });

/** A programme in core that lists sales, of ₮1 a point unless `fields` says otherwise. */
export const addProgram = (orgId: string, fields: Partial<LoyaltyProgramSeed> = {}) =>
  loyalty.addProgram(orgId, {
    name: `Club ${String(Math.random())}`,
    pointValue: 100,
    plugins: ['sales'],
    ...fields,
  });

/** An owner's balance in a programme as core holds it: points, tier. */
export const balanceIn = (
  orgId: string,
  owner: { ownerType: 'customer' | 'company'; ownerId: string },
  programId: string,
) => {
  const row = loyalty
    .balances(orgId)
    .find(
      (balance) =>
        balance.programId === programId &&
        balance.ownerType === owner.ownerType &&
        balance.ownerId === owner.ownerId,
    );

  return { balance: row?.balance ?? 0, tier: row?.tier ?? null };
};

/** What sales wrote in core for the owner, oldest first: each entry's kind and points. */
export const movesIn = (orgId: string, owner: { ownerType: string; ownerId: string }) =>
  loyalty
    .entries(orgId)
    .filter((entry) => entry.ownerType === owner.ownerType && entry.ownerId === owner.ownerId)
    .map((entry) => [entry.kind, entry.amount] as const);

/** A member giving the owner points in core by hand, as an adjustment. */
export const givePoints = async (
  orgId: string,
  owner: { ownerType: 'customer' | 'company'; ownerId: string },
  programId: string,
  points: number,
) => {
  await loyalty
    .forOrg(orgId, { member: 'member-1' })
    .loyalty.adjust({ programId, ...owner, points, reason: 'Opening balance' });
};

/** A member changing a programme in core (Settings › Loyalty programmes). */
export const editProgram = (
  orgId: string,
  id: string,
  fields: Omit<Partial<LoyaltyProgramSeed>, 'tiers'>,
) => loyalty.forOrg(orgId, { member: 'member-1' }).loyaltyPrograms.update({ id, ...fields });

/** Tiers set by hand or by sales (no thresholds), lowest first, keyed by their lower-case names. */
export const tiersOf = (...names: string[]) =>
  names.map((name) => ({ key: name.toLowerCase(), name, minPoints: null }));

/** A member setting the owner's tier by hand in core. */
export const setTierByHand = (
  orgId: string,
  owner: { ownerType: 'customer' | 'company'; ownerId: string },
  programId: string,
  tier: string | null,
) => loyalty.forOrg(orgId, { member: 'member-1' }).loyalty.setTier({ programId, ...owner, tier });

/** The owner's entries in core, oldest first. */
export const entriesOf = (orgId: string, owner: { ownerType: string; ownerId: string }) =>
  loyalty
    .entries(orgId)
    .filter((entry) => entry.ownerType === owner.ownerType && entry.ownerId === owner.ownerId);
