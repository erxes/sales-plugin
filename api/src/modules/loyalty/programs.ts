import { LoyaltyTier, tiersByThreshold } from '@erxes/core-contract';
import { passCoreError } from '@erxes/plugin-sdk';
import { ORPCError } from '@orpc/server';
import { z } from 'zod';
import { core, permission } from '#/core.ts';
import { readsCore } from '#/orpc.ts';

// Loyalty programmes are core's (Settings › Loyalty programmes). Sales reads the ones that list
// it: its campaigns, rules, payment types and rewards name them by id. A programme core no longer
// lists for sales is gone or no longer shared, and a save naming it is refused.

/** A programme as sales reads it from core: `archived` for core's date. */
export const Program = z.object({
  id: z.string(),
  name: z.string(),
  /** Money one point pays, in the smallest unit of the organisation's currency. */
  pointValue: z.int(),
  tiers: z.array(LoyaltyTier),
  archived: z.boolean(),
});

export type Program = z.infer<typeof Program>;

/** Core's programmes that list sales, archived ones too, oldest first. Call it outside a transaction. */
export const salesPrograms = async (orgId: string): Promise<Program[]> => {
  const { data } = await core
    .forOrg(orgId)
    .loyaltyPrograms.list({ includeArchived: true })
    .catch(passCoreError('loyalty'));

  return data.map(({ id, name, pointValue, tiers, archivedAt }) => ({
    id,
    name,
    pointValue,
    tiers,
    archived: archivedAt !== null,
  }));
};

/** Core's programmes for sales when `programIds` names any; asks core only then. */
export const programsNamed = (orgId: string, programIds: (string | null | undefined)[]) =>
  programIds.some(Boolean) ? salesPrograms(orgId) : Promise.resolve([]);

const refuse = (message: string, programId: string) =>
  new ORPCError('BAD_REQUEST', { message, data: { programId } });

/** A setting's programme core still lists for sales, archived or not; refused with what to do. */
export const listedProgram = (programs: Program[], id: string) => {
  const program = programs.find((candidate) => candidate.id === id);

  if (!program) {
    throw refuse(
      'This loyalty programme is gone from erxes, or no longer lists Sales: pick another, or add Sales to it in Settings › Loyalty programmes',
      id,
    );
  }

  return program;
};

/** The programme a save names, from `programs`: one core still lists for sales, live. */
export const liveProgram = (programs: Program[], id: string) => {
  const program = listedProgram(programs, id);

  if (program.archived) throw refuse(`Loyalty programme "${program.name}" is archived`, id);

  return program;
};

/** A tier's name, or its key when the programme no longer has it. */
export const tierName = (program: Pick<Program, 'tiers'>, key: string | null) =>
  key ? (program.tiers.find((tier) => tier.key === key)?.name ?? key) : null;

/**
 * Refuses tier rules and rewards in a programme whose tiers follow points earned: core sets them
 * by its thresholds, and only a programme without thresholds takes a tier from sales.
 */
export const assertTiersByHand = (program: Pick<Program, 'name' | 'tiers'>) => {
  if (tiersByThreshold(program.tiers)) {
    throw new ORPCError('BAD_REQUEST', {
      message: `"${program.name}" tiers follow the points owners earn, so sales can’t set them`,
    });
  }
};

/** Members who pick programmes: on campaigns, rules, rewards, payment types and POS. */
const picking = [
  permission('loyalty.view'),
  permission('loyalty_campaign.manage'),
  permission('loyalty_assignment.manage'),
  permission('voucher.manage'),
  permission('coupon.manage'),
  permission('pipeline.manage'),
  permission('pos.manage'),
] as const;

/** Core's programmes that list sales, archived ones marked, for the forms that pick them. */
const list = readsCore(...picking)
  .route({
    summary:
      "List core's loyalty programmes that list sales in their plugins, archived ones marked",
  })
  .output(z.array(Program))
  .handler(({ context: { member } }) => salesPrograms(member.orgId));

export const loyaltyProgramProcedures = { list };
