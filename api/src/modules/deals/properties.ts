import { CustomFieldsPatch, CustomValue } from '@erxes/core-contract';
import { passCoreError } from '@erxes/plugin-sdk';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { core, permission } from '#/core.ts';
import { deals } from '#/db/schema/deals.ts';
import { callsCore, reads } from '#/orpc.ts';
import { Id } from '#/modules/shared.ts';
import { dealFor } from './deals.service.ts';

/** The record type core keeps the deals' custom fields under, as the UI config names it. */
export const DEAL_PROPERTIES_TYPE = 'sales.deal';

const Values = z.record(z.string(), CustomValue);

/**
 * The deal's custom field values by field id. Other keys a deal holds (an old import's, or a
 * value too long for a field) are left out: no field shows them.
 */
const fieldValues = (properties: Record<string, unknown>): z.infer<typeof Values> =>
  Object.fromEntries(
    Object.entries(properties).flatMap(([key, value]) => {
      const parsed = CustomValue.safeParse(value);

      return parsed.success ? [[key, parsed.data]] : [];
    }),
  );

const values = reads(permission('deal.view'))
  .route({ summary: "Get a deal's custom field values by field id" })
  .input(z.object({ id: Id }))
  .output(Values)
  .handler(async ({ input, context: { tx, member } }) =>
    fieldValues((await dealFor(tx, member, input.id)).deal.properties),
  );

/**
 * Saves a patch of the deal's custom field values (`null` clears one), as core's Properties tab
 * sends it. Core checks it against the fields; only the patched keys change, so an answer
 * accounting or Erkhet wrote meanwhile stays.
 */
const saveProperties = callsCore(permission('deal.manage'))
  .route({
    summary: "Save changes to a deal's custom field values, checked by core; null clears a value",
  })
  .input(z.object({ id: Id, patch: CustomFieldsPatch }))
  .output(Values)
  .handler(async ({ input, context: { member, inOrg } }) => {
    const current = await inOrg(
      async (tx) => (await dealFor(tx, member, input.id)).deal.properties,
    );

    const checked = await core
      .forOrg(member.orgId)
      .fields.check({
        contentType: DEAL_PROPERTIES_TYPE,
        current: fieldValues(current),
        patch: input.patch,
      })
      .catch(passCoreError('properties'));

    return inOrg(async (tx) => {
      const { deal } = await dealFor(tx, member, input.id);
      const next = { ...deal.properties };

      for (const key of Object.keys(input.patch)) {
        const value = checked.values[key];

        if (value === undefined) delete next[key];
        else next[key] = value;
      }

      await tx
        .update(deals)
        .set({ properties: next, updatedBy: member.userId })
        .where(eq(deals.id, deal.id));

      return fieldValues(next);
    });
  });

export const propertyProcedures = { properties: values, saveProperties };
