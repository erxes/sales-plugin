import { z } from 'zod';
import { OWNER_TYPES, POINT_OWNER_TYPES } from '#/db/schema/loyalty.ts';
import { Id } from '#/modules/shared.ts';

export const OwnerType = z.enum(OWNER_TYPES);

/** Whose vouchers or coupon codes: core's customer, company or team member. */
export const Owner = z.object({ ownerType: OwnerType, ownerId: Id });

export type Owner = z.infer<typeof Owner>;

/** Whose points: core's customer or company. */
export const PointOwner = z.object({ ownerType: z.enum(POINT_OWNER_TYPES), ownerId: Id });

export type PointOwner = z.infer<typeof PointOwner>;
