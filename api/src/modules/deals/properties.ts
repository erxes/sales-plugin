import { DataExtensionValuesCheck } from '@erxes/core-contract';
import { passCoreError } from '@erxes/plugin-sdk';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { core, permission } from '#/core.ts';
import { DEAL_FIELDS_TYPE } from '#/fields.ts';
import { deals } from '#/db/schema/deals.ts';
import { callsCore, reads } from '#/orpc.ts';
import { Id } from '#/modules/shared.ts';
import { dealFor } from './deals.service.ts';

/** Values by field id, as a deal keeps them in `properties`. */
const Values = z.record(z.string(), z.json());

/**
 * The deal's values by field id. Accounting's and Erkhet's answers share the map: core's Fields
 * tab shows only fields' ids, and `dataValues.check` keeps the keys that are no field's.
 */
export const fieldValues = (properties: Record<string, unknown>) =>
  Values.parse(
    Object.fromEntries(Object.entries(properties).filter(([key]) => Id.safeParse(key).success)),
  );

const values = reads(permission('deal.view'))
  .route({ summary: "Get a deal's Data Extensions field values by field id" })
  .input(z.object({ id: Id }))
  .output(Values)
  .handler(async ({ input, context: { tx, member } }) =>
    fieldValues((await dealFor(tx, member, input.id)).deal.properties),
  );

/**
 * Saves a patch of the deal's field values (`null` clears one), as core's Fields tab sends it.
 * Core checks it against the fields and the member's role; only the patched keys change, so an
 * answer accounting or Erkhet wrote meanwhile stays.
 */
const saveProperties = callsCore(permission('deal.manage'))
  .route({
    summary: "Save changes to a deal's field values, checked by core; null clears a value",
  })
  .input(z.object({ id: Id, patch: DataExtensionValuesCheck.shape.patch }))
  .output(Values)
  .handler(async ({ input, context: { member, inOrg } }) => {
    const current = await inOrg(
      async (tx) => (await dealFor(tx, member, input.id)).deal.properties,
    );

    const checked = await core
      .forOrg(member.orgId)
      .dataValues.check({
        recordType: DEAL_FIELDS_TYPE,
        current: fieldValues(current),
        patch: input.patch,
        userId: member.userId,
      })
      .catch(passCoreError('fields'));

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
