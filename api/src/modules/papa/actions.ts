import { ORPCError } from '@orpc/server';
import { withOrg } from '#/db/client.ts';
import {
  approvePhoto,
  cancelAccepted,
  cancelAnnounced,
  endCargo,
  markPaidOutside,
  payFromWallet,
  photo,
  wallet,
} from './api.ts';
import { askPapa, papaFor } from './connection.ts';
import { CANCELLABLE, fromTugrik, LOCAL } from './mapping.ts';
import { refreshDelivery } from './refresh.ts';
import { deliveryOf, sentOf, updateDelivery } from './state.ts';
import { PapaError } from './transport.ts';

// What a member does to a delivery Papa holds. Each reads Papa again after, so the order shows
// what Papa says now.

const CANCEL_REASON_MAX = 500;

const sentDelivery = async (orgId: string, orderId: string) =>
  sentOf(await withOrg(orgId, (tx) => deliveryOf(tx, orderId)));

/** Cancels a delivery no driver has started, with why and who. */
export const cancelDelivery = async (
  orgId: string,
  orderId: string,
  { reason, userId }: { reason: string | null; userId: string },
) => {
  // A failed send left a Papa order behind: cancel it by Papa's own status.
  const first = await sentDelivery(orgId, orderId);
  const row = first.status === LOCAL.failed ? sentOf(await refreshDelivery(orgId, orderId)) : first;

  if (!CANCELLABLE.includes(row.status)) {
    throw new ORPCError('BAD_REQUEST', { message: `A ${row.status} delivery can't be cancelled` });
  }

  const { papa } = await papaFor(orgId);

  await askPapa(() =>
    row.status === 'CREATING_SHIPPING'
      ? cancelAccepted(papa, row.papaOrderId)
      : cancelAnnounced(papa, row.papaOrderId),
  );

  await updateDelivery(orgId, row.id, {
    cancelReason: reason?.trim().slice(0, CANCEL_REASON_MAX) || null,
    cancelledBy: userId,
  });

  return refreshDelivery(orgId, orderId);
};

/** The store closes a started delivery itself, as when the receiver confirmed by phone. */
export const markDelivered = async (orgId: string, orderId: string) => {
  const row = await sentDelivery(orgId, orderId);

  if (row.status !== 'START' || !row.cargoId) {
    throw new ORPCError('BAD_REQUEST', {
      message: 'Only a started delivery can be marked delivered',
    });
  }

  const { cargoId } = row;
  const { papa } = await papaFor(orgId);

  await askPapa(() => endCargo(papa, cargoId));

  return refreshDelivery(orgId, orderId);
};

export const PAPA_PAY_METHODS = ['wallet', 'outside'] as const;

/**
 * Pays a delivered order Papa could not take from the wallet: from the wallet again (after a
 * top-up), or as paid outside Papa (cash, transfer).
 */
export const payDelivery = async (
  orgId: string,
  orderId: string,
  method: (typeof PAPA_PAY_METHODS)[number],
) => {
  const row = await sentDelivery(orgId, orderId);

  if (row.isPaid) throw new ORPCError('BAD_REQUEST', { message: 'This delivery is paid already' });

  if (row.status !== 'END') {
    throw new ORPCError('BAD_REQUEST', { message: 'Only a delivered order can be paid' });
  }

  const { settings, papa } = await papaFor(orgId);

  await askPapa(async () => {
    if (method === 'outside') return markPaidOutside(papa, row.papaOrderId);

    try {
      return await payFromWallet(papa, row.papaOrderId, settings.staffId);
    } catch (error) {
      if (error instanceof PapaError && /үлдэгдэл/i.test(error.message)) {
        throw new PapaError(
          `${error.message}. The Papa wallet is too low: top it up in the Papa Business app`,
          error.status,
        );
      }

      throw error;
    }
  });

  return refreshDelivery(orgId, orderId);
};

/** The driver's photo of the hand-over, once there is one. */
export const photoOf = async (orgId: string, orderId: string) => {
  const row = await withOrg(orgId, (tx) => deliveryOf(tx, orderId));

  if (!row?.shippingId) return null;

  const { shippingId } = row;
  const { papa } = await papaFor(orgId);
  const proof = await askPapa(() => photo(papa, shippingId));

  return proof
    ? {
        id: proof.id,
        image: proof.image ?? null,
        receiverName: proof.other_receive_name ?? null,
        receiverPhone: proof.other_receive_phone ?? null,
        description: proof.description ?? null,
      }
    : null;
};

/** Accepts the driver's photo, which ends the delivery. */
export const approveDeliveryPhoto = async (orgId: string, orderId: string) => {
  const proof = await photoOf(orgId, orderId);

  if (!proof) throw new ORPCError('BAD_REQUEST', { message: 'The driver has sent no photo yet' });

  const { papa } = await papaFor(orgId);

  await askPapa(() => approvePhoto(papa, proof.id));

  return refreshDelivery(orgId, orderId);
};

/**
 * The business wallet Papa takes fees from once a delivery ends; `available` is what a new fee
 * can use, since Papa holds part for deliveries under way.
 */
export const walletOf = async (orgId: string) => {
  const { papa } = await papaFor(orgId);
  const answer = await askPapa(() => wallet(papa));
  const balance = fromTugrik(answer.balance) ?? 0;
  const hold = fromTugrik(answer.hold) ?? 0;

  return {
    code: answer.code ?? null,
    balance,
    hold,
    available: balance - hold,
    allowNegative: Boolean(answer.allow_negative),
  };
};
