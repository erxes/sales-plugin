import { createSelectSchema } from 'drizzle-zod';
import { z } from 'zod';
import { PAPA_SIZES, papaDeliveries, papaSettings } from '#/db/schema/papa.ts';
import { Id } from '#/modules/shared.ts';
import { PAPA_PAY_METHODS } from './actions.ts';

export const PapaDelivery = createSelectSchema(papaDeliveries).omit({ orgId: true });

/** The account as members see it: the secret and token stay on the server. */
export const PapaAccountRow = createSelectSchema(papaSettings)
  .omit({ orgId: true, clientSecret: true, accessToken: true, tokenExpiresAt: true })
  .extend({ hasSecret: z.boolean() });

export const OrderRef = z.object({ orderId: Id });

const Phone = z.string().trim().max(50);

export const QuoteInput = OrderRef.extend({
  address: z.string().trim().min(1).max(500),
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
  size: z.enum(PAPA_SIZES).nullish(),
});

export const SendInput = OrderRef.extend({
  receiverName: z.string().trim().max(100).nullish(),
  receiverPhone: Phone.nullish(),
  note: z.string().trim().max(500).nullish(),
  receiverPays: z.boolean().default(false),
});

export const CancelInput = OrderRef.extend({ reason: z.string().trim().max(500).nullish() });

export const PayInput = OrderRef.extend({ method: z.enum(PAPA_PAY_METHODS) });

const Choice = z.object({ id: z.string(), name: z.string() });

export const Choices = z.object({
  locations: z.array(Choice),
  categories: z.array(Choice),
  conditions: z.array(Choice),
});

export const Address = z.object({
  id: z.string(),
  address: z.string().nullable(),
  locationId: z.string().nullable(),
  latitude: z.number().nullable(),
  longitude: z.number().nullable(),
});

export const Photo = z
  .object({
    id: z.string(),
    image: z.string().nullable(),
    receiverName: z.string().nullable(),
    receiverPhone: z.string().nullable(),
    description: z.string().nullable(),
  })
  .nullable();

export const WalletRow = z.object({
  code: z.string().nullable(),
  balance: z.number(),
  hold: z.number(),
  available: z.number(),
  allowNegative: z.boolean(),
});
