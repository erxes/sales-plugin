import { z } from 'zod';
import { OWNER_TYPES } from '#/db/schema/loyalty.ts';
import { Id } from '#/modules/shared.ts';

export const OwnerType = z.enum(OWNER_TYPES);

/** Whose points: core's customer, company or team member. */
export const Owner = z.object({ ownerType: OwnerType, ownerId: Id });

export type Owner = z.infer<typeof Owner>;
