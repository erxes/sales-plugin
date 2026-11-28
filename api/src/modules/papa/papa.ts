import { z } from 'zod';
import { permission } from '#/core.ts';
import { columnsOf, found } from '#/modules/shared.ts';
import { papaSettings } from '#/db/schema/papa.ts';
import { callsCore, reads, readsCore } from '#/orpc.ts';
import { addresses } from './api.ts';
import {
  approveDeliveryPhoto,
  cancelDelivery,
  markDelivered,
  payDelivery,
  photoOf,
  walletOf,
} from './actions.ts';
import { AccountInput, AddressInput, addAddress, choicesFor, saveAccount } from './account.ts';
import { askPapa, papaFor } from './connection.ts';
import { DeliveryPage, deliveryList, ListInput } from './list.ts';
import { refreshDelivery } from './refresh.ts';
import { deliveryReport, Report, ReportInput } from './report.ts';
import {
  Address,
  CancelInput,
  Choices,
  OrderRef,
  PapaAccountRow,
  PapaDelivery,
  PayInput,
  Photo,
  QuoteInput,
  SendInput,
  WalletRow,
} from './schemas.ts';
import { quoteDelivery, sendDelivery } from './send.ts';
import { deliveryOf } from './state.ts';

// Papa Logistic delivers POS delivery orders. Every call to Papa runs outside a transaction
// (`callsCore`, `readsCore`): Papa can take seconds to answer.

const view = permission('papa.view');
const send = permission('papa.send');
const manage = permission('papa.manage');

const {
  clientSecret: _clientSecret,
  accessToken: _accessToken,
  tokenExpiresAt: _tokenExpiresAt,
  ...accountColumns
} = columnsOf(papaSettings);

const account = reads(view)
  .route({ summary: 'Get the Papa account, secret hidden; null until it is connected' })
  .output(PapaAccountRow.nullable())
  .handler(async ({ context: { tx } }) => {
    const [row] = await tx.select(accountColumns).from(papaSettings);

    return row ? { ...row, hasSecret: true } : null;
  });

const saveAccountProcedure = callsCore(manage)
  .route({ summary: 'Connect the Papa account; Papa checks the id and secret before it is saved' })
  .input(AccountInput)
  .output(PapaAccountRow)
  .handler(async ({ input, context: { member, inOrg } }) => {
    await saveAccount(member.orgId, member.userId, input);

    const row = found('Papa account')(
      await inOrg((tx) => tx.select(accountColumns).from(papaSettings)),
    );

    return { ...row, hasSecret: true };
  });

const choices = readsCore(view)
  .route({ summary: "List Papa's districts, cargo categories and conditions" })
  .output(Choices)
  .handler(({ context: { member } }) => choicesFor(member.orgId));

const addressList = readsCore(view)
  .route({ summary: "List the Papa account's pick-up addresses" })
  .output(z.array(Address))
  .handler(async ({ context: { member } }) => {
    const { papa } = await papaFor(member.orgId);
    const rows = await askPapa(() => addresses(papa));

    return rows.map((row) => ({
      id: row.id,
      address: row.address ?? null,
      locationId: row.location_id ?? null,
      latitude: row.latitude ?? null,
      longitude: row.longitude ?? null,
    }));
  });

const addAddressProcedure = callsCore(manage)
  .route({ summary: 'Add a pick-up address to the Papa account' })
  .input(AddressInput)
  .output(z.object({ id: z.string() }))
  .handler(async ({ input, context: { member } }) => ({
    id: (await addAddress(member.orgId, input)).id,
  }));

const wallet = readsCore(view)
  .route({ summary: 'Get the Papa wallet delivery fees are paid from, in minor units' })
  .output(WalletRow)
  .handler(({ context: { member } }) => walletOf(member.orgId));

const delivery = reads(view)
  .route({ summary: "Get a POS order's Papa delivery; null until it is priced" })
  .input(OrderRef)
  .output(PapaDelivery.nullable())
  .handler(async ({ input, context: { tx } }) => (await deliveryOf(tx, input.orderId)) ?? null);

const quote = callsCore(send)
  .route({ summary: "Price a POS delivery order's delivery to its pin with Papa" })
  .input(QuoteInput)
  .output(PapaDelivery)
  .handler(({ input: { orderId, ...rest }, context: { member } }) =>
    quoteDelivery(member.orgId, orderId, rest),
  );

const sendProcedure = callsCore(send)
  .route({ summary: 'Send a priced delivery to Papa, which announces it to drivers' })
  .input(SendInput)
  .output(PapaDelivery)
  .handler(({ input: { orderId, ...rest }, context: { member } }) =>
    sendDelivery(member.orgId, orderId, rest, member.userId),
  );

const refresh = callsCore(send)
  .route({ summary: 'Ask Papa about a delivery now, and move its deal' })
  .input(OrderRef)
  .output(PapaDelivery)
  .handler(({ input, context: { member } }) => refreshDelivery(member.orgId, input.orderId));

const cancel = callsCore(send)
  .route({ summary: 'Cancel a Papa delivery no driver has started, with why' })
  .input(CancelInput)
  .output(PapaDelivery)
  .handler(({ input, context: { member } }) =>
    cancelDelivery(member.orgId, input.orderId, {
      reason: input.reason ?? null,
      userId: member.userId,
    }),
  );

const markDeliveredProcedure = callsCore(send)
  .route({ summary: 'Close a started Papa delivery as delivered, without pincode or photo' })
  .input(OrderRef)
  .output(PapaDelivery)
  .handler(({ input, context: { member } }) => markDelivered(member.orgId, input.orderId));

const pay = callsCore(send)
  .route({ summary: "Pay a delivered order's Papa fee: from the wallet, or as paid outside Papa" })
  .input(PayInput)
  .output(PapaDelivery)
  .handler(({ input, context: { member } }) =>
    payDelivery(member.orgId, input.orderId, input.method),
  );

const photo = readsCore(view)
  .route({ summary: "Get the driver's photo of the hand-over; null until there is one" })
  .input(OrderRef)
  .output(Photo)
  .handler(({ input, context: { member } }) => photoOf(member.orgId, input.orderId));

const approvePhoto = callsCore(send)
  .route({ summary: "Accept the driver's photo, which ends the delivery" })
  .input(OrderRef)
  .output(PapaDelivery)
  .handler(({ input, context: { member } }) => approveDeliveryPhoto(member.orgId, input.orderId));

const report = reads(view)
  .route({ summary: 'Count Papa deliveries by day or month sent, with amounts in minor units' })
  .input(ReportInput)
  .output(Report)
  .handler(({ input, context: { tx } }) => deliveryReport(tx, input));

const list = reads(view)
  .route({ summary: 'List the deliveries sent to Papa, newest first, one per order, paged' })
  .input(ListInput)
  .output(DeliveryPage)
  .handler(({ input, context: { tx } }) => deliveryList(tx, input));

export const papaProcedures = {
  account,
  saveAccount: saveAccountProcedure,
  choices,
  addresses: addressList,
  addAddress: addAddressProcedure,
  wallet,
  delivery,
  quote,
  send: sendProcedure,
  refresh,
  cancel,
  markDelivered: markDeliveredProcedure,
  pay,
  photo,
  approvePhoto,
  report,
  list,
};
