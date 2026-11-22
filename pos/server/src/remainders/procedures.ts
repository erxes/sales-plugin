import { tillProcedure } from '#/orders/orders.ts';
import { refetchRemainders, stockOf } from './remainders.ts';

/** The POS's stock as the hub keeps it. */
const list = tillProcedure.handler(async ({ context: { till } }) =>
  [...(await stockOf(till.posId)).values()].map(({ posId: _posId, ...row }) => row),
);

/** Fetches the menu's stock from Erkhet again. */
const refetch = tillProcedure.handler(({ context: { till } }) => refetchRemainders(till));

export const remainderProcedures = { list, refetch };
