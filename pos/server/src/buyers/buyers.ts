import { PosBuyer, PosBuyerCreate, PosBuyers, PosBuyerSearch } from '@sales/api/pos-client';
import { callSales } from '#/configs/cloud.ts';
import { tillProcedure } from '#/orders/orders.ts';

// Core's contacts are online only: offline, the till sells without a buyer.

/** Customers or companies matching the cashier's search. */
const search = tillProcedure
  .input(PosBuyerSearch)
  .handler(
    async ({ context: { till }, input }) =>
      (await callSales(till.token, '/buyers/search', PosBuyers, input)).buyers,
  );

/** Adds a customer, or finds the one with that phone or email. */
const create = tillProcedure
  .input(PosBuyerCreate)
  .handler(({ context: { till }, input }) => callSales(till.token, '/buyers', PosBuyer, input));

export const buyerProcedures = { search, create };
