import { useQuery } from '@tanstack/react-query';
import { orpc, PLUGIN } from '~/orpc.ts';

/** A voucher in core's side panel. */
export const VOUCHER_TYPE = `${PLUGIN}:voucher`;

/** The voucher on its own page, where its panel's expand button leads. */
export const voucherPath = (id: string) => `/${PLUGIN}/loyalty/voucher/${encodeURIComponent(id)}`;

/** The voucher a panel shows, with its sales and history; its slots share this one query. */
export const useVoucher = (id: string) =>
  useQuery(orpc.vouchers.get.queryOptions({ input: { id } }));

/** What every change to a voucher refetches: the vouchers, and the campaigns that count them. */
export const VOUCHER_KEYS = [orpc.vouchers.key(), orpc.voucherCampaigns.key()];
