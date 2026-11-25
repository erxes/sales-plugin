import type { PluginMember } from '@erxes/plugin-sdk';
import { ORPCError } from '@orpc/server';
import { and, eq, inArray, ne, or, sql } from 'drizzle-orm';
import { z } from 'zod';
import { permission } from '#/core.ts';
import { type Tx, withOrg } from '#/db/client.ts';
import { voucherCampaigns, vouchers, voucherUses } from '#/db/schema/vouchers.ts';
import { callsCore, readsCore } from '#/orpc.ts';
import { dealFor, dealHolders } from '#/modules/deals/deals.service.ts';
import { linesOf } from '#/modules/deals/lines.service.ts';
import { assertStageAllows } from '#/modules/pipelines/visibility.ts';
import { Id, mapInSequence } from '#/modules/shared.ts';
import { categoryPathsOf, coverageOf } from '../coupons/check.ts';
import {
  discountParts,
  type FreeUnits,
  HELD_FOR_NOTHING,
  type Line,
  NOTHING_OFF,
  productsOn,
  spreadUnits,
  takenBy,
  totalBeforeOffers,
} from './dealLines.ts';
import {
  ATTEMPTS,
  coveredBy,
  dealStanding,
  dealTarget,
  pickRefusal,
  settleOnDeal,
} from './dealRestate.ts';
import { voucherOf } from './lifecycle.ts';
import { checkVoucher, onTarget } from './sales.ts';
import { VoucherRow } from './schemas.ts';
import { expiresAtSql, type Holder, stateSql, type Voucher, voucherColumns } from './terms.ts';

// A deal's vouchers: the discount voucher a member picks for it, the bonus vouchers its customer
// and company have giving free units by themselves, and the ones it could pick instead.

/** At most this many vouchers to pick from, those ending soonest first. */
const CHOICES = 100;

const DealVoucherRow = VoucherRow.extend({
  /** The free units it gives the deal; 1 for a discount voucher. */
  units: z.number(),
  /** The deal used it when it was won. */
  redeemed: z.boolean(),
});

const VoucherChoice = VoucherRow.extend({
  /** Whether the deal can take it now; `reason` says why not. */
  canPick: z.boolean(),
  reason: z.string().nullable(),
});

const DealVouchers = z.object({
  /** Whether the deal can pick a voucher: it is open, neither won, lost nor archived. */
  open: z.boolean(),
  /** The discount voucher on the deal; null without one. */
  picked: DealVoucherRow.extend({
    /** Why the deal can't be won with it as it stands: it takes nothing off; null while it can. */
    reason: z.string().nullable(),
  }).nullable(),
  /** The bonus vouchers giving the deal free units. */
  bonus: z.array(DealVoucherRow),
  /** The open discount vouchers of the deal's customer and company, but the picked one. */
  choices: z.array(VoucherChoice),
});

const withCampaign = eq(voucherCampaigns.id, vouchers.campaignId);

/** The deal's vouchers with the units each takes and the products it covers, oldest first. */
const onDeal = (tx: Tx, dealId: string) =>
  tx
    .select({
      ...voucherColumns,
      units: voucherUses.quantity,
      redeemed: sql<boolean>`${voucherUses.redeemedAt} is not null`,
      coveredProductIds: voucherUses.coveredProductIds,
    })
    .from(voucherUses)
    .innerJoin(vouchers, eq(vouchers.id, voucherUses.voucherId))
    .innerJoin(voucherCampaigns, withCampaign)
    .where(onTarget(dealTarget(dealId)))
    .orderBy(voucherUses.createdAt, voucherUses.id);

/** The holders' open, unexpired discount vouchers of active campaigns, ending soonest first. */
const openVouchersOf = (tx: Tx, holders: Holder[], pickedId: string | null) =>
  tx
    .select(voucherColumns)
    .from(vouchers)
    .innerJoin(voucherCampaigns, withCampaign)
    .where(
      and(
        eq(vouchers.voucherType, 'discount'),
        inArray(vouchers.status, ['new', 'held']),
        eq(voucherCampaigns.status, 'active'),
        ne(stateSql, 'expired'),
        or(
          ...holders.map((holder) =>
            and(eq(vouchers.ownerType, holder.ownerType), eq(vouchers.ownerId, holder.ownerId)),
          ),
        ),
        pickedId ? ne(vouchers.id, pickedId) : undefined,
      ),
    )
    .orderBy(sql`${expiresAtSql} asc nulls last`, vouchers.createdAt, vouchers.id)
    .limit(CHOICES);

/** Why the voucher can't go on the deal, as picking it would refuse it; null when it can. */
const refusalOf = (tx: Tx, input: Parameters<typeof checkVoucher>[1]) =>
  checkVoucher(tx, input).then(
    () => null,
    (error: unknown) => {
      if (error instanceof ORPCError) return error.message;

      throw error;
    },
  );

/**
 * The deal, its vouchers and the holders' open ones, each with why picking it would be refused:
 * the check a pick runs, one voucher at a time.
 */
const readDeal = async (tx: Tx, member: PluginMember, dealId: string) => {
  await dealFor(tx, member, dealId);

  const deal = await dealStanding(tx, dealId);
  const rows = await onDeal(tx, dealId);
  const lines = await linesOf(tx, dealId);
  const picked = rows.find((row) => row.voucherType === 'discount') ?? null;
  const holders = dealHolders(deal);
  const target = dealTarget(dealId);
  const spend = { totalAmount: totalBeforeOffers(lines, deal.currency), currency: deal.currency };

  const why = pickRefusal(
    deal,
    picked && { title: picked.campaignTitle, redeemed: picked.redeemed },
  );

  const open = holders.length ? await openVouchersOf(tx, holders, picked?.id ?? null) : [];

  const refusals = await mapInSequence(
    open,
    async (voucher) =>
      why ?? (await refusalOf(tx, { voucherId: voucher.id, holders, target, spend })),
  );

  return { deal, rows, lines, picked, open, refusals };
};

/** Whether the discount voucher takes anything off what the lines have left after `free`. */
const takesFrom = (
  lines: Line[],
  { currency, free }: { currency: string; free: FreeUnits },
  voucher: Pick<Voucher, 'kind' | 'value'>,
  covered: Set<string>,
) => takenBy(discountParts(lines, currency, voucher, covered, free)) > 0;

/**
 * What `ofDeal` answers: the deal's vouchers, and those it could pick with why not. A voucher a
 * pick would take passes too only if it takes something off what the lines have left after
 * their free units; what each covers comes from one read of core's catalog, outside the
 * transaction, for all of them.
 */
const vouchersOfDeal = async (member: PluginMember, dealId: string) => {
  const { deal, rows, lines, picked, open, refusals } = await withOrg(member.orgId, (tx) =>
    readDeal(tx, member, dealId),
  );

  const productIds = productsOn(lines);
  const bonus = rows.filter((row) => row.voucherType === 'bonus');

  const paths = await categoryPathsOf(
    member.orgId,
    productIds,
    open.filter((_, index) => !refusals[index]).map((voucher) => voucher.restrictions),
  );

  const priced = {
    currency: deal.currency,
    free: spreadUnits(
      lines,
      bonus.map((row) => ({
        voucherId: row.id,
        productId: row.bonusProductId ?? '',
        units: row.units,
      })),
    ).free,
  };

  const reasonOf = (voucher: (typeof open)[number], index: number) =>
    refusals[index] ??
    (takesFrom(lines, priced, voucher, coverageOf(voucher.restrictions, productIds, paths))
      ? null
      : NOTHING_OFF);

  const heldForNothing =
    picked !== null &&
    !picked.redeemed &&
    !takesFrom(lines, priced, picked, new Set(picked.coveredProductIds));

  return {
    open: deal.standing === 'open',
    picked: picked && { ...picked, reason: heldForNothing ? HELD_FOR_NOTHING : null },
    bonus,
    choices: open.map((voucher, index) => {
      const reason = reasonOf(voucher, index);

      return { ...voucher, canPick: reason === null, reason };
    }),
  };
};

/** The deal's discount voucher, its bonus vouchers, and the vouchers it could pick instead. */
const ofDeal = readsCore(permission('deal.view'))
  .route({
    summary: "Get a deal's discount voucher, bonus vouchers and the vouchers it could pick instead",
  })
  .input(z.object({ dealId: Id }))
  .output(DealVouchers)
  .handler(({ input, context: { member } }) => vouchersOfDeal(member, input.dealId));

/**
 * Puts the discount voucher on the deal, or takes it off with null, and restates its vouchers.
 * Reads core's products outside the transactions; a deal changed meanwhile is read again.
 */
const setDealVoucher = async (
  member: PluginMember,
  input: { dealId: string; voucherId: string | null },
  attempt = 1,
): Promise<z.infer<typeof DealVouchers>> => {
  const { dealId, voucherId } = input;

  const read = await withOrg(member.orgId, async (tx) => {
    const { stage } = await dealFor(tx, member, dealId);

    assertStageAllows(member, stage.canEditMemberIds, 'edit deals in');

    return {
      restrictions: voucherId ? (await voucherOf(tx, voucherId)).voucher.restrictions : null,
      productIds: productsOn(await linesOf(tx, dealId)),
    };
  });

  const plan = {
    voucherId,
    productIds: read.productIds,
    covered: await coveredBy(member.orgId, read.restrictions, read.productIds),
  };

  const settled = await withOrg(member.orgId, (tx) =>
    settleOnDeal(tx, dealId, plan, { mode: 'pick', by: member.userId }),
  );

  if (settled) return vouchersOfDeal(member, dealId);

  if (attempt >= ATTEMPTS) {
    throw new ORPCError('CONFLICT', { message: 'The deal changed meanwhile; try again' });
  }

  return setDealVoucher(member, input, attempt + 1);
};

/**
 * Picks the discount voucher for the deal, checked first so one the deal can't take never
 * sticks, or takes it off with null. A deal takes one at a time; its discount comes off the
 * lines the voucher covers.
 */
const setOnDeal = callsCore(permission('deal.manage'))
  .route({
    summary: "Pick a deal's discount voucher, discounting the lines it covers; null takes it off",
  })
  .input(z.object({ dealId: Id, voucherId: Id.nullable() }))
  .output(DealVouchers)
  .handler(({ input, context: { member } }) => setDealVoucher(member, input));

export const dealVoucherProcedures = { ofDeal, setOnDeal };
