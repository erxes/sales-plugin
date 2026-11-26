import { ORPCError } from '@orpc/server';
import { z } from 'zod';
import { withOrg } from '#/db/client.ts';
import { audit } from '#/db/core-functions.ts';
import { PAPA_ENVIRONMENTS, papaSettings } from '#/db/schema/papa.ts';
import { config } from '#/config.ts';
import { Id } from '#/modules/shared.ts';
import { createAddress, createStaff, findStaffId } from './api.ts';
import { askPapa, papaFor, referencesFor, settingsOf } from './connection.ts';
import { mnPhone } from './mapping.ts';
import { connect } from './transport.ts';

// The organisation's Papa account: its client id and secret, checked by signing in, and the
// staff member orders are created as (made when the account has none).

const Text = z.string().trim().min(1).max(255);

export const AccountInput = z.object({
  environment: z.enum(PAPA_ENVIRONMENTS),
  clientId: Text,
  /** Left out: the saved one stays. */
  clientSecret: Text.optional(),
  /** Used only when the Papa account has no staff member yet. */
  staff: z.object({ phone: Text, email: z.email(), firstname: Text, lastname: Text }).optional(),
});

export const AddressInput = z.object({
  locationId: Id,
  address: z.string().trim().min(1).max(500),
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
});

/** Signs in with the account and finds, or makes, its staff member. */
const checkAccount = async (input: z.output<typeof AccountInput>, clientSecret: string) => {
  let token: string | null = null;

  const papa = connect(
    { url: config.papaUrls[input.environment], clientId: input.clientId, clientSecret },
    {
      get: () => Promise.resolve(token),
      set: (fresh) => {
        token = fresh;

        return Promise.resolve();
      },
    },
  );

  const signedIn = await papa.authenticate();
  const staffId = await findStaffId(papa, signedIn.staff_id);

  if (staffId) return { staffId, token: signedIn.access_token };

  const phone = mnPhone(input.staff?.phone);

  if (!input.staff || !phone) {
    throw new ORPCError('BAD_REQUEST', {
      message: 'This Papa account has no staff member yet: fill in the staff phone, email and name',
    });
  }

  const created = await createStaff(papa, { ...input.staff, phone });

  return { staffId: created.id, token: signedIn.access_token };
};

/** Saves the account once Papa takes it. */
export const saveAccount = async (
  orgId: string,
  userId: string,
  input: z.output<typeof AccountInput>,
) => {
  const saved = await withOrg(orgId, settingsOf);
  const clientSecret = input.clientSecret ?? saved?.clientSecret;

  if (!clientSecret) {
    throw new ORPCError('BAD_REQUEST', { message: 'Enter the Papa client secret' });
  }

  const checked = await askPapa(() => checkAccount(input, clientSecret));

  const fields = {
    environment: input.environment,
    clientId: input.clientId,
    clientSecret,
    staffId: checked.staffId,
    accessToken: checked.token,
    tokenExpiresAt: new Date(Date.now() + 45 * 60_000),
    updatedBy: userId,
  };

  await withOrg(orgId, async (tx) => {
    await tx
      .insert(papaSettings)
      .values({ ...fields, orgId })
      .onConflictDoUpdate({ target: papaSettings.orgId, set: fields });

    await audit(tx, userId, {
      action: 'papa.settings.saved',
      targetType: 'papa_settings',
      targetId: orgId,
      label: 'Papa account',
      changes: {
        environment: input.environment,
        clientId: input.clientId,
        secretChanged: Boolean(input.clientSecret),
      },
    });
  });
};

const Choice = z.looseObject({
  id: z.union([z.string(), z.number()]).transform(String),
  name: z.string().nullish(),
  title: z.string().nullish(),
});

/** Papa's list as id and name; rows without an id are left out. */
const choicesOf = (rows: unknown[] | null | undefined) =>
  (rows ?? []).flatMap((row) => {
    const choice = Choice.safeParse(row).data;

    return choice ? [{ id: choice.id, name: choice.name ?? choice.title ?? choice.id }] : [];
  });

/** Papa's districts, cargo categories and conditions, for the POS's settings. */
export const choicesFor = async (orgId: string) => {
  const references = await referencesFor(orgId);

  return {
    locations: choicesOf(references.locations),
    categories: choicesOf(references.categories),
    conditions: choicesOf(references.conditions),
  };
};

/** Adds a pick-up address to the Papa account. */
export const addAddress = async (orgId: string, input: z.output<typeof AddressInput>) => {
  const { settings, papa } = await papaFor(orgId);

  return askPapa(() => createAddress(papa, { ...input, staffId: settings.staffId }));
};
