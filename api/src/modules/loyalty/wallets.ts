import { centiToPoints, LoyaltyWallet as CoreWallet, pointsToCenti } from '@erxes/core-contract';
import { passCoreError } from '@erxes/plugin-sdk';
import { ORPCError } from '@orpc/server';
import { z } from 'zod';
import { core, permission } from '#/core.ts';
import type { OwnerType } from '#/db/schema/loyalty.ts';
import { readsCore } from '#/orpc.ts';

// Loyalty wallets are core's. Sales reads the ones that list it in their plugins (Settings ›
// Loyalty in core): its campaigns, rules, payment types and rewards name them by id. A wallet
// that core no longer lists for sales is gone or no longer shared, and a save naming it is refused.

/** A wallet as sales reads it from core: points as numbers, `archived` for core's date. */
export const Wallet = CoreWallet.pick({
  id: true,
  name: true,
  ownerType: true,
  decimals: true,
  pointValue: true,
  currencyRatio: true,
  pendingDays: true,
  tiers: true,
  tierMeasure: true,
}).extend({
  spendRules: z.object({
    minBalance: z.number().nullable(),
    maxShare: z.int().nullable(),
    step: z.number().nullable(),
  }),
  archived: z.boolean(),
});

export type Wallet = z.infer<typeof Wallet>;

const ofCore = ({ archivedAt, ...wallet }: z.output<typeof CoreWallet>): Wallet => ({
  ...Wallet.omit({ archived: true }).parse(wallet),
  archived: archivedAt !== null,
});

/** Core's wallets that list sales, archived ones too, oldest first. Call it outside a transaction. */
export const salesWallets = async (orgId: string) => {
  const { data } = await core
    .forOrg(orgId)
    .loyaltyWallets.list({ includeArchived: true })
    .catch(passCoreError('loyalty'));

  return data.map(ofCore);
};

/** Core's wallets for sales when `walletIds` names any; asks core only then. */
export const walletsNamed = (orgId: string, walletIds: (string | null | undefined)[]) =>
  walletIds.some(Boolean) ? salesWallets(orgId) : Promise.resolve([]);

const refuse = (message: string, walletId: string) =>
  new ORPCError('BAD_REQUEST', { message, data: { walletId } });

/** A setting's wallet core still lists for sales, archived or not; refused with what to do. */
export const listedWallet = (wallets: Wallet[], id: string) => {
  const wallet = wallets.find((candidate) => candidate.id === id);

  if (!wallet) {
    throw refuse(
      'This loyalty wallet is gone from erxes, or no longer lists Sales in its plugins: pick another, or add Sales to it in Settings › Loyalty',
      id,
    );
  }

  return wallet;
};

/**
 * The wallet a save names, from `wallets`: one core still lists for sales, live, holding
 * `ownerType`'s points when given. Anything else is refused with what to do.
 */
export const liveWallet = (wallets: Wallet[], id: string, ownerType?: OwnerType) => {
  const wallet = listedWallet(wallets, id);

  if (wallet.archived) throw refuse(`Loyalty wallet "${wallet.name}" is archived`, id);

  if (ownerType && wallet.ownerType !== ownerType) {
    throw refuse(`"${wallet.name}" holds ${wallet.ownerType} points, not ${ownerType} points`, id);
  }

  return wallet;
};

/** Centipoints of the wallet's smallest point: 100 for whole points, 10 for tenths, 1. */
const unitOf = (wallet: Pick<Wallet, 'decimals'>) => 10 ** (2 - wallet.decimals);

/**
 * What paying `amount` money costs in the wallet's points, rounded up to its smallest point, as
 * core charges a spend of that much. In integers: money is whole minor units.
 */
export const pointsFor = (amount: number, wallet: Pick<Wallet, 'decimals' | 'pointValue'>) => {
  const unit = BigInt(unitOf(wallet));
  const per = BigInt(wallet.pointValue) * unit;

  return centiToPoints(Number(((BigInt(amount) * 100n + per - 1n) / per) * unit));
};

/**
 * The most money points may pay of a sale of `totalAmount` by the wallet's `maxShare`, as core's
 * settle checks a payment: the value of its points, which cost the money rounded up, in the
 * wallet's smallest point or its steps. All of it without a share rule.
 */
export const shareOf = (
  totalAmount: number,
  wallet: Pick<Wallet, 'decimals' | 'pointValue' | 'spendRules'>,
) => {
  const { maxShare, step } = wallet.spendRules;

  if (maxShare === null) return totalAmount;

  const align = BigInt((step === null ? null : pointsToCenti(step)) ?? unitOf(wallet));
  const value = BigInt(wallet.pointValue);
  // The most centipoints worth no more than the share: money times 100 on both sides, as core.
  const most = (BigInt(totalAmount) * BigInt(maxShare)) / value;

  return Number(((most - (most % align)) * value) / 100n);
};

/** `points` rounded down to the wallet's precision, as core takes them (an earning floors). */
export const walletPoints = (points: number, wallet: Pick<Wallet, 'decimals'>) => {
  // Hundredths read from the number's own digits first: 0.29 is 29, never 28.99….
  const centi = Math.floor(Math.round(points * 1_000_000) / 10_000);

  return centiToPoints(centi - (centi % unitOf(wallet)));
};

/** The wallet's tiers members can still pick, lowest first. */
export const liveTiers = (wallet: Pick<Wallet, 'tiers'>) =>
  wallet.tiers.filter((tier) => !tier.deprecated).toSorted((a, b) => a.order - b.order);

/** A tier's name, or its key when the wallet no longer has it. */
export const tierName = (wallet: Pick<Wallet, 'tiers'>, key: string | null) =>
  key ? (wallet.tiers.find((tier) => tier.key === key)?.name ?? key) : null;

/** Where a tier sits; none sits below every tier. */
export const tierOrder = (wallet: Pick<Wallet, 'tiers'>, key: string | null) =>
  key ? (wallet.tiers.find((tier) => tier.key === key)?.order ?? -1) : -1;

/** Refuses tier rules and rewards in a wallet whose tiers follow a measure in core. */
export const assertTiersByHand = (wallet: Pick<Wallet, 'name' | 'tierMeasure'>) => {
  if (wallet.tierMeasure) {
    throw new ORPCError('BAD_REQUEST', {
      message: `"${wallet.name}" tiers follow what owners buy in core, so sales can’t set them`,
    });
  }
};

/** Members who pick wallets: on campaigns, rules, rewards, payment types and POS. */
const picking = [
  permission('loyalty.view'),
  permission('loyalty_campaign.manage'),
  permission('loyalty_assignment.manage'),
  permission('voucher.manage'),
  permission('coupon.manage'),
  permission('pipeline.manage'),
  permission('pos.manage'),
] as const;

/** Core's wallets that list sales, archived ones marked, for the forms that pick them. */
const list = readsCore(...picking)
  .route({
    summary: "List core's loyalty wallets that list sales in their plugins, archived ones marked",
  })
  .output(z.array(Wallet))
  .handler(({ context: { member } }) => salesWallets(member.orgId));

export const loyaltyWalletProcedures = { list };
