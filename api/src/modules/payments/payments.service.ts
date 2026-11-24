import type { EbarimtSettings, PaymentGateway } from '@erxes/core-contract';
import { passCoreError } from '@erxes/plugin-sdk';
import { ORPCError } from '@orpc/server';
import { core } from '#/core.ts';

// Each seller (a POS, a pipeline) keeps core's ids only: the gateways it offers and the eBarimt
// config its receipts come from. Read them against core's lists, which drop what core no longer
// has. Call these outside a transaction.

/** The organisation's payment gateways, as Settings › Integrations connected them. */
export const gatewaysOf = async (orgId: string) =>
  (await core.forOrg(orgId).payments.gateways().catch(passCoreError('payments'))).data;

/** The organisation's active payment gateways. */
export const activeGateways = async (orgId: string) =>
  (await gatewaysOf(orgId)).filter((gateway) => gateway.status === 'active');

/** The organisation's eBarimt configs, the default first. */
export const ebarimtConfigsOf = async (orgId: string) =>
  (await core.forOrg(orgId).ebarimt.configs().catch(passCoreError('eBarimt'))).data;

/**
 * The gateways a seller offers at checkout: its own that core still has active, in its order
 * (`own`); every active one when none of its own is left.
 */
export const offeredGateways = (active: PaymentGateway[], picked: string[]) => {
  const byId = new Map(active.map((gateway) => [gateway.id, gateway]));
  const own = picked.flatMap((id) => byId.get(id) ?? []);

  return own.length ? { gateways: own, own: true } : { gateways: active, own: false };
};

/**
 * The gateway a seller's invoice goes through: `asked` when the seller offers it, else the
 * seller's only one; undefined leaves it to core's default.
 */
export const invoiceGateway = (active: PaymentGateway[], picked: string[], asked?: string) => {
  const { gateways, own } = offeredGateways(active, picked);

  if (asked) {
    if (!gateways.some((gateway) => gateway.id === asked)) {
      throw new ORPCError('BAD_REQUEST', { message: 'This payment account is not offered here' });
    }

    return asked;
  }

  return own && gateways.length === 1 ? gateways[0]?.id : undefined;
};

/** The first of `ids` core still has, else its default config; null when it has none. */
export const pickEbarimt = (
  configs: EbarimtSettings[],
  ...ids: (string | null | undefined)[]
): EbarimtSettings | null =>
  ids.flatMap((id) => configs.find((config) => config.id === id) ?? [])[0] ??
  configs.find((config) => config.isDefault) ??
  null;

/** Refuses a gateway or eBarimt config core doesn't have right now. */
export const assertPaymentChoice = async (
  orgId: string,
  choice: { gatewayIds: string[]; ebarimtId: string | null },
) => {
  const [gateways, configs] = await Promise.all([
    choice.gatewayIds.length ? gatewaysOf(orgId) : [],
    choice.ebarimtId ? ebarimtConfigsOf(orgId) : [],
  ]);

  const known = new Set(gateways.map((gateway) => gateway.id));

  if (choice.gatewayIds.some((id) => !known.has(id))) {
    throw new ORPCError('BAD_REQUEST', { message: 'No such payment account' });
  }

  if (choice.ebarimtId && !configs.some((config) => config.id === choice.ebarimtId)) {
    throw new ORPCError('BAD_REQUEST', { message: 'No such eBarimt config' });
  }
};
