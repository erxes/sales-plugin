import { ORPCError } from '@orpc/server';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { withOrg } from '#/db/client.ts';
import { erkhetPosConfigs } from '#/db/schema/erkhet.ts';
import { lookupProducts } from '#/modules/deals/catalog.ts';
import { credentialsOf, enabledSettings } from './config.ts';
import { ACTIONS } from './documents.ts';
import { authOf, getApi, messageBody, sendMessage } from './erkhet-api.ts';

// What sales asks Erkhet: whether documents arrived, and what is in stock.

const settingsOrFail = async (orgId: string) => {
  const settings = await withOrg(orgId, enabledSettings);

  if (!settings)
    throw new ORPCError('BAD_REQUEST', { message: 'Connect Erkhet in its settings first' });

  return settings;
};

const Synced = z.record(
  z.string(),
  z.looseObject({
    isSynced: z.boolean().optional(),
    date: z.string().nullish(),
    bill_number: z.string().nullish(),
    customer: z.string().nullish(),
  }),
);

const Checked = z.looseObject({ data: z.unknown().optional() });

const notUnderstood = () =>
  new ORPCError('BAD_GATEWAY', { message: 'Erkhet answered in a way sales does not understand' });

/** Erkhet's `data` comes as an object or as its JSON. */
const syncedOf = (response: unknown) => {
  const data = Checked.safeParse(response).data?.data ?? response;
  let parsed: unknown = data;

  if (typeof data === 'string') {
    try {
      parsed = JSON.parse(data);
    } catch {
      throw notUnderstood();
    }
  }

  const synced = Synced.safeParse(parsed);

  if (!synced.success) throw notUnderstood();

  return synced.data;
};

/** Whether Erkhet has the deals' or POS orders' documents, by id. */
export const checkSynced = async (orgId: string, ids: string[]) => {
  const settings = await settingsOrFail(orgId);
  const credentials = credentialsOf(settings);

  const result = await sendMessage(
    credentials.url,
    messageBody(ACTIONS.checkSynced, { ...authOf(credentials), orderIds: JSON.stringify(ids) }),
  );

  if (!result.ok) {
    throw new ORPCError(result.reached ? 'BAD_REQUEST' : 'SERVICE_UNAVAILABLE', {
      message: `Erkhet: ${result.error}`,
    });
  }

  const synced = syncedOf(result.response);

  return ids.map((id) => {
    const found = synced[id];

    return {
      id,
      synced: found?.isSynced ?? false,
      date: found?.date ?? null,
      billNumber: found?.bill_number ?? null,
      customer: found?.customer ?? null,
    };
  });
};

/** Stock by account, location and product code. */
const Remainders = z.record(
  z.string(),
  z.record(z.string(), z.record(z.string(), z.coerce.number())),
);

/** Where to count: the POS's account and location, or the ones given (comma-separated). */
const placesOf = async (
  orgId: string,
  input: { posId?: string; accounts?: string; locations?: string },
) => {
  if (input.posId) {
    const posId = input.posId;

    const [config] = await withOrg(orgId, (tx) =>
      tx
        .select({ account: erkhetPosConfigs.account, location: erkhetPosConfigs.location })
        .from(erkhetPosConfigs)
        .where(eq(erkhetPosConfigs.posId, posId)),
    );

    return { accounts: config?.account ?? '', locations: config?.location ?? '' };
  }

  return { accounts: input.accounts ?? '', locations: input.locations ?? '' };
};

const split = (codes: string) =>
  codes
    .split(',')
    .map((code) => code.trim())
    .filter(Boolean);

/** What Erkhet has of each product, in total and by account and location. */
export const remainders = async (
  orgId: string,
  input: { productIds: string[]; posId?: string; accounts?: string; locations?: string },
) => {
  const places = await placesOf(orgId, input);
  const accounts = split(places.accounts);
  const locations = split(places.locations);

  if (!accounts.length || !locations.length) {
    throw new ORPCError('BAD_REQUEST', { message: 'Give the accounts and locations to count in' });
  }

  const settings = await settingsOrFail(orgId);
  const products = await lookupProducts(orgId, input.productIds);
  const codes = [...products.values()].flatMap((product) => (product.code ? [product.code] : []));

  const answer = codes.length
    ? await getApi(settings.url, {
        kind: 'remainder',
        api_key: settings.apiKey,
        api_secret: settings.apiSecret,
        check_relate: codes.length < 4 ? '1' : '',
        accounts: accounts.join(','),
        locations: locations.join(','),
        inventories: codes.join(','),
      })
    : {};

  const parsed = Remainders.safeParse(answer);

  if (!parsed.success) throw notUnderstood();

  const stock = parsed.data;

  return input.productIds.map((productId) => {
    const code = products.get(productId)?.code ?? null;

    const found = code
      ? accounts.flatMap((account) =>
          locations.flatMap((location) => {
            const remainder = stock[account]?.[location]?.[code];

            return remainder === undefined ? [] : [{ account, location, remainder }];
          }),
        )
      : [];

    return {
      productId,
      code,
      remainder: found.reduce((sum, place) => sum + place.remainder, 0),
      remainders: found,
    };
  });
};
