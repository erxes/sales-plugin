import { ORPCError } from '@orpc/server';
import { ClientConfig } from '@sales/api/pos-client';
import { eq } from 'drizzle-orm';
import { db } from '#/db/client.ts';
import { poses } from '#/db/schema.ts';
import { logger } from '#/logger.ts';
import { pullConfig } from './cloud.ts';

/** Pulls the config and keeps it with the token, replacing what the hub had for that POS. */
export const savePos = async (token: string) => {
  const pulled = await pullConfig(token);
  const row = { name: pulled.pos.name, token, config: pulled, pulledAt: new Date() };

  await db
    .insert(poses)
    .values({ id: pulled.pos.id, ...row })
    .onConflictDoUpdate({ target: poses.id, set: row });

  return pulled;
};

/**
 * The hub's POS with its config, or NOT_FOUND. A config an older hub kept, in a shape this one
 * can't read, is pulled again; offline, the till is told to sync once it is back.
 */
export const storedPos = async (posId: string) => {
  const [row] = await db.select().from(poses).where(eq(poses.id, posId));

  if (!row) throw new ORPCError('NOT_FOUND', { message: 'This hub has no such POS' });

  const parsed = ClientConfig.safeParse(row.config);

  if (parsed.success) return { ...row, config: parsed.data };

  logger.warn({ posId, issues: parsed.error.issues }, 'the kept config is outdated: pulling again');

  const config = await savePos(row.token).catch((error: unknown) => {
    throw new ORPCError('SERVICE_UNAVAILABLE', {
      message: 'Тохиргоо хуучирсан байна: интернэт холбогдсоны дараа Sync Config дарна уу',
      cause: error,
    });
  });

  return { ...row, name: config.pos.name, config };
};
