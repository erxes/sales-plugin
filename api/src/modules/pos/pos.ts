import { escapeLike } from '@erxes/plugin-sdk/filter';
import { ORPCError } from '@orpc/server';
import { and, asc, eq, ilike } from 'drizzle-orm';
import { z } from 'zod';
import { permission } from '#/core.ts';
import type { Tx } from '#/db/client.ts';
import { audit } from '#/db/core-functions.ts';
import { pos, posOrders, posSlots, posTokens, productGroups } from '#/db/schema/pos.ts';
import { callsCore, reads, writes } from '#/orpc.ts';
import { columnsOf, found, Id, Removed } from '#/modules/shared.ts';
import { assertCampaigns, assertTierBands } from '#/modules/loyalty/scores/campaigns.service.ts';
import { programPaymentRows } from '#/modules/loyalty/scores/paymentRows.ts';
import { type Program, programsNamed } from '#/modules/loyalty/programs.ts';
import { assertPaymentChoice } from '#/modules/payments/payments.service.ts';
import { PaymentChoice, SavedChoice } from '#/modules/payments/schemas.ts';
import { assertTeamRefs } from '#/modules/teams/teams.service.ts';
import { nextRevision } from './client/revision.ts';
import { assertPlaceAllowed, waitsForPlace } from './places.ts';
import { posFor, saveGroups, saveSlots } from './pos.service.ts';
import { GroupInput, Pos, PosFields, PosProductGroup, PosSlot, SlotInput } from './schemas.ts';
import { issueToken } from './tokens.ts';

const columns = columnsOf(pos);
const one = found('POS');
const view = permission('pos.view');
const manage = permission('pos.manage');

const list = reads(view)
  .route({ summary: 'List POS by name, searched by name, optionally only online or offline ones' })
  .input(
    z.object({
      search: z.string().trim().max(200).optional(),
      isOnline: z.boolean().optional(),
    }),
  )
  .output(z.array(Pos.extend({ tokenIssuedAt: z.date().nullable() })))
  .handler(({ input, context: { tx } }) =>
    tx
      .select({ ...columns, tokenIssuedAt: posTokens.createdAt })
      .from(pos)
      // A POS id is unique across organisations, so it alone finds the POS's token.
      .leftJoin(posTokens, eq(posTokens.posId, pos.id))
      .where(
        and(
          input.search ? ilike(pos.name, `%${escapeLike(input.search)}%`) : undefined,
          input.isOnline === undefined ? undefined : eq(pos.isOnline, input.isOnline),
        ),
      )
      .orderBy(asc(pos.name), asc(pos.createdAt)),
  );

/** A POS with its menu groups and tables. */
const get = reads(view)
  .route({ summary: 'Get one POS with its menu groups and tables' })
  .input(z.object({ id: Id }))
  .output(
    Pos.extend({
      productGroups: z.array(PosProductGroup),
      slots: z.array(PosSlot),
      needsStockPlace: z.boolean().meta({
        description:
          'The POS uses stock with neither a branch nor a department while another POS names one: it keeps no stock in erxes until it names its own',
      }),
    }),
  )
  .handler(async ({ input, context: { tx } }) => {
    const current = await posFor(tx, input.id);

    const [place] = await tx
      .select({ waits: waitsForPlace })
      .from(pos)
      .where(eq(pos.id, current.id));

    return {
      ...current,
      needsStockPlace: place?.waits ?? false,
      productGroups: await tx
        .select(columnsOf(productGroups))
        .from(productGroups)
        .where(eq(productGroups.posId, current.id))
        .orderBy(asc(productGroups.order)),
      slots: await tx
        .select(columnsOf(posSlots))
        .from(posSlots)
        .where(eq(posSlots.posId, current.id))
        .orderBy(asc(posSlots.code)),
    };
  });

type Fields = z.infer<typeof PosFields>;

/** Core's programmes for sales, when the POS names one: its tier's or a payment type's. */
const programsOf = (orgId: string, fields: Fields) =>
  programsNamed(orgId, [
    fields.earnTier?.programId,
    ...fields.paymentTypes.map((row) => row.programId),
  ]);

/**
 * The fields a save writes: the teams and score campaign the POS names are this organisation's,
 * its tier and payment programmes core's that list sales (`programs`), and its programmes'
 * payment types are keyed by programme. Its branch and department are one stock place, written
 * whole: a side left out is none.
 */
const posValues = async (tx: Tx, fields: Fields, programs: Program[]) => {
  await assertTeamRefs(tx, { ...fields, branchIds: fields.allowBranchIds });
  await assertCampaigns(tx, [fields.earnCampaignId]);

  if (fields.earnTier) assertTierBands(programs, fields.earnTier.programId, fields.earnTier.bands);

  return {
    ...fields,
    branchId: fields.branchId ?? null,
    departmentId: fields.departmentId ?? null,
    paymentTypes: programPaymentRows(programs, fields.paymentTypes),
  };
};

type Values = Awaited<ReturnType<typeof posValues>>;

/** Whether the save changes the POS's stock place, or starts using stock. */
const placeChanged = (
  before: Pick<
    Values,
    'branchId' | 'departmentId' | 'showRemainder' | 'checkRemainder' | 'saveRemainder'
  >,
  after: Values,
) =>
  before.branchId !== after.branchId ||
  before.departmentId !== after.departmentId ||
  (after.showRemainder && !before.showRemainder) ||
  (after.checkRemainder && !before.checkRemainder) ||
  (after.saveRemainder && !before.saveRemainder);

/** Creates a POS and its client token; the token is shown this once. */
const create = callsCore(manage)
  .route({ summary: 'Create a POS and its client token; the token is shown only this once' })
  .input(PosFields)
  .output(Pos.extend({ token: z.string() }))
  .handler(async ({ input, context: { member, inOrg } }) => {
    const programs = await programsOf(member.orgId, input);

    return inOrg(async (tx) => {
      const values = await posValues(tx, input, programs);

      await assertPlaceAllowed(tx, null, values);

      const created = one(
        await tx
          .insert(pos)
          .values({ ...values, orgId: member.orgId, createdBy: member.userId })
          .returning(columns),
      );

      const token = await issueToken(tx, member.orgId, created.id);

      await audit(tx, member.userId, {
        action: 'pos.created',
        targetType: 'pos',
        targetId: created.id,
        label: created.name,
      });

      return { ...created, token };
    });
  });

/** Replaces the POS's settings with the form's. */
const update = callsCore(manage)
  .route({ summary: "Replace a POS's settings with the ones given" })
  .input(PosFields.extend({ id: Id }))
  .output(Pos)
  .handler(async ({ input: { id, ...fields }, context: { member, inOrg } }) => {
    const programs = await programsOf(member.orgId, fields);

    return inOrg(async (tx) => {
      const before = await posFor(tx, id);

      const values = await posValues(tx, fields, programs);

      // A POS keeps the place it has; only a new place or a new use of stock is checked.
      if (placeChanged(before, values)) await assertPlaceAllowed(tx, id, values);

      const updated = one(
        await tx
          .update(pos)
          .set({ ...values, ...nextRevision })
          .where(eq(pos.id, id))
          .returning(columns),
      );

      await audit(tx, member.userId, {
        action: 'pos.updated',
        targetType: 'pos',
        targetId: id,
        label: updated.name,
        changes: {
          before: Object.fromEntries(Object.entries(before).filter(([key]) => key in fields)),
          after: values,
        },
      });

      return updated;
    });
  });

/** A new client token; the POS client signed in with the old one must be set up again. */
const issueClientToken = writes(manage)
  .route({
    summary: 'Issue a new client token for a POS; its till must then be set up again with it',
  })
  .input(z.object({ id: Id }))
  .output(z.object({ token: z.string() }))
  .handler(async ({ input, context: { tx, member } }) => {
    await posFor(tx, input.id);

    return { token: await issueToken(tx, member.orgId, input.id) };
  });

/** Removes a POS that has taken no orders, with its menu, tables, covers and token. */
const remove = writes(manage)
  .route({
    summary: "Delete a POS with no orders, and its menu, tables, covers and token; can't be undone",
  })
  .input(z.object({ id: Id }))
  .output(Removed)
  .handler(async ({ input, context: { tx, member } }) => {
    const current = await posFor(tx, input.id);

    const [order] = await tx
      .select({ id: posOrders.id })
      .from(posOrders)
      .where(eq(posOrders.posId, current.id))
      .limit(1);

    if (order) {
      throw new ORPCError('CONFLICT', { message: 'This POS has orders, so it stays' });
    }

    await tx.delete(pos).where(eq(pos.id, current.id));
    await audit(tx, member.userId, {
      action: 'pos.removed',
      targetType: 'pos',
      targetId: current.id,
      label: current.name,
    });

    return { id: current.id };
  });

/** Replaces the POS's menu groups with `groups`, in that order. */
const setProductGroups = writes(manage)
  .route({ summary: "Replace a POS's menu groups with the ones given, in that order" })
  .input(z.object({ posId: Id, groups: z.array(GroupInput).max(200) }))
  .output(z.array(PosProductGroup))
  .handler(async ({ input, context: { tx, member } }) => {
    await posFor(tx, input.posId);

    return saveGroups(tx, member.orgId, input.posId, input.groups);
  });

/** Replaces the POS's tables with `slots`. */
const setSlots = writes(manage)
  .route({ summary: "Replace a POS's tables with the ones given" })
  .input(z.object({ posId: Id, slots: z.array(SlotInput).max(1000) }))
  .output(z.array(PosSlot))
  .handler(async ({ input, context: { tx, member } }) => {
    await posFor(tx, input.posId);

    return saveSlots(tx, member.orgId, input.posId, input.slots);
  });

/**
 * The gateways the till offers, first shown first, and the eBarimt config its receipts come
 * from; checked against core's, then saved at once (the payments card).
 */
const setPayments = callsCore(manage)
  .route({
    summary: "Set a POS's payment gateways, in order, and eBarimt config, checked against core",
  })
  .input(PaymentChoice)
  .output(SavedChoice)
  .handler(async ({ input: { id, gatewayIds, ebarimtId }, context: { member, inOrg } }) => {
    await assertPaymentChoice(member.orgId, { gatewayIds, ebarimtId });

    return inOrg(async (tx) => {
      const { name, ...saved } = one(
        await tx
          .update(pos)
          .set({ paymentGatewayIds: gatewayIds, ebarimtId, ...nextRevision })
          .where(eq(pos.id, id))
          .returning({
            id: pos.id,
            name: pos.name,
            paymentGatewayIds: pos.paymentGatewayIds,
            ebarimtId: pos.ebarimtId,
          }),
      );

      await audit(tx, member.userId, {
        action: 'pos.payments_changed',
        targetType: 'pos',
        targetId: id,
        label: name,
        changes: { gatewayIds, ebarimtId },
      });

      return saved;
    });
  });

export const posProcedures = {
  list,
  get,
  create,
  update,
  issueClientToken,
  remove,
  setProductGroups,
  setSlots,
  setPayments,
};
