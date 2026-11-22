import type { ClientConfig } from '@sales/api/pos-client';
import { z } from 'zod';
import { logger } from '#/logger.ts';

// The kitchen and waiting screen settings, kept as JSON in the POS settings; read through these.

const KitchenScreen = z.object({
  isActive: z.boolean().default(false),
  /** When an order reaches the kitchen: once paid, when "Захиалах" is clicked, or either. */
  showType: z.enum(['', 'paid', 'click']).default(''),
  isPrint: z.boolean().default(false),
});

const WaitingScreen = z.object({
  isActive: z.boolean().default(false),
  /** How long a ready order stays up, or how many show. */
  type: z.enum(['time', 'count']).default('time'),
  value: z.coerce.number().int().min(0).default(0),
  contentUrl: z.string().default(''),
});

const Permissions = z.object({
  cashiers: z.object({ seeReport: z.boolean().default(false) }).default({ seeReport: false }),
});

/** The settings as `schema` reads them; settings it can't read are logged and left at their defaults. */
const read = <T extends z.ZodObject>(
  schema: T,
  name: string,
  settings: Record<string, unknown>,
) => {
  const parsed = schema.safeParse(settings);

  if (parsed.success) return parsed.data;

  logger.warn({ name, issues: parsed.error.issues }, 'POS settings unreadable: using the defaults');

  return schema.parse({});
};

export const kitchenScreen = (config: ClientConfig) =>
  read(KitchenScreen, 'kitchenScreen', config.pos.kitchenScreen);

export const waitingScreen = (config: ClientConfig) =>
  read(WaitingScreen, 'waitingScreen', config.pos.waitingScreen);

export const permissions = (config: ClientConfig) =>
  read(Permissions, 'permissionConfig', config.pos.permissionConfig);
