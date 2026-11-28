import { ORPCError } from '@orpc/server';
import { config } from '#/config.ts';
import { type Tx, withOrg } from '#/db/client.ts';
import { papaSettings } from '#/db/schema/papa.ts';
import { references } from './api.ts';
import type { References } from './answers.ts';
import { connect, PapaError } from './transport.ts';

// The organisation's Papa account, connected. Papa doesn't say how long a token lasts, so it
// is kept for 45 minutes on the settings row.

const TOKEN_TTL_MS = 45 * 60_000;

const REFERENCES_TTL_MS = 24 * 60 * 60_000;

type PapaSettings = typeof papaSettings.$inferSelect;

/** A connection to `settings`' account that keeps its token on the settings row. */
const connectSettings = (orgId: string, settings: PapaSettings) => {
  let token =
    settings.accessToken && settings.tokenExpiresAt && settings.tokenExpiresAt > new Date()
      ? settings.accessToken
      : null;

  return connect(
    {
      url: config.papaUrls[settings.environment],
      clientId: settings.clientId,
      clientSecret: settings.clientSecret,
    },
    {
      get: () => Promise.resolve(token),
      set: async (fresh) => {
        token = fresh;

        // Row-level security keeps the update to the organisation's one row.
        await withOrg(orgId, (tx) =>
          tx
            .update(papaSettings)
            .set({ accessToken: fresh, tokenExpiresAt: new Date(Date.now() + TOKEN_TTL_MS) }),
        );
      },
    },
  );
};

export const settingsOf = async (tx: Tx) => {
  const [settings] = await tx.select().from(papaSettings);

  return settings ?? null;
};

/** The organisation's Papa account, connected; refused until it is set up. */
export const papaFor = async (orgId: string) => {
  const settings = await withOrg(orgId, settingsOf);

  if (!settings) {
    throw new ORPCError('BAD_REQUEST', { message: 'Connect Papa in Sales settings first' });
  }

  return { settings, papa: connectSettings(orgId, settings) };
};

/**
 * A Papa failure as the caller sees it, with Papa's own message: a refusal (a wrong secret, a
 * pin outside Papa's area) is the caller's to fix; no answer or Papa's own failure is a bad
 * gateway.
 */
export const asOrpc = (error: unknown) => {
  if (!(error instanceof PapaError)) return error;

  const code = error.status === 0 || error.status >= 500 ? 'BAD_GATEWAY' : 'BAD_REQUEST';

  return new ORPCError(code, { message: error.message, cause: error });
};

/** Runs a Papa call, its failure turned into an oRPC error. */
export const askPapa = async <T>(work: () => Promise<T>) => {
  try {
    return await work();
  } catch (error) {
    throw asOrpc(error);
  }
};

const cached = new Map<string, { at: number; value: References }>();

/** Papa's districts, categories and conditions, kept a day. */
export const referencesFor = async (orgId: string) => {
  const { papa } = await papaFor(orgId);
  const hit = cached.get(papa.url);

  if (hit && Date.now() - hit.at < REFERENCES_TTL_MS) return hit.value;

  const value = await askPapa(() => references(papa));

  cached.set(papa.url, { at: Date.now(), value });

  return value;
};
