import { useMutation, useQuery } from '@tanstack/react-query';
import { toAmountInput } from 'erxes-ui';
import { useState } from 'react';
import { useMutationHandlers } from '~/lib/mutations.ts';
import type { DealDetail, PaymentType } from '~/lib/types.ts';
import { orpc } from '~/orpc.ts';
import {
  balanceOf,
  onlineOf,
  paidOf,
  payloadOf,
  payRest,
  type PayRow,
  problemsOf,
  raisedOf,
  rowsOf,
  toggleRow,
  totalsOf,
} from './payDraft.ts';

/** An online invoice being asked for: its type and the amount as typed. */
export interface InvoiceDraft {
  type: string;
  text: string;
}

/** What the deal's invoices still wait for, in its currency. */
const useWaiting = (dealId: string) => {
  const list = useQuery(orpc.dealInvoices.list.queryOptions({ input: { dealId } }));

  return (list.data ?? [])
    .filter((invoice) => invoice.status === 'pending')
    .reduce((sum, invoice) => sum + invoice.amount, 0);
};

/** An online type's card pressed: its invoice draft for what is left, or the drafts without it. */
const toggleInvoice = (drafts: InvoiceDraft[], type: string, text: string) =>
  drafts.some((draft) => draft.type === type)
    ? drafts.filter((draft) => draft.type !== type)
    : [...drafts, { type, text }];

/** Saves the rows as the deal's payments; `onSaved` runs once the deal has them. */
const useSavePayments = (onSaved: () => void) =>
  useMutation(
    orpc.deals.update.mutationOptions(
      useMutationHandlers(
        [
          orpc.deals.key(),
          orpc.stages.key(),
          orpc.loyaltyAccounts.key(),
          orpc.scoreCampaigns.key(),
        ],
        onSaved,
      ),
    ),
  );

/**
 * The pay area's draft: the payments typed so far, the invoices being asked for, what they leave
 * to pay, and saving them.
 */
export const usePayDraft = (deal: DealDetail, types: PaymentType[], onSaved: () => void) => {
  const online = onlineOf(types);
  const byType = new Map(types.map((payment) => [payment.type, payment]));
  const [rows, setRows] = useState(() => rowsOf(deal, online));
  const [invoices, setInvoices] = useState<InvoiceDraft[]>([]);
  const [code, setCode] = useState('');
  const waiting = useWaiting(deal.id);
  const update = useSavePayments(onSaved);
  const totals = totalsOf(deal);

  // What is left in a currency once `next` is paid; invoices still waiting count in the deal's.
  const leftBy = (next: PayRow[]) => {
    const paid = paidOf(deal, online, next);

    return (currency: string) =>
      (totals.get(currency) ?? 0) -
      (paid.get(currency) ?? 0) -
      (currency === deal.currency ? waiting : 0);
  };

  // The types paid more that take the customer's code, by title.
  const needingCode = (next: PayRow[]) => [
    ...new Set(
      raisedOf(deal, next).flatMap((row) => {
        const payment = byType.get(row.type);

        return payment?.requireCode ? [payment.title] : [];
      }),
    ),
  ];

  const save = (next: PayRow[]) => {
    const customerCode = code.trim();

    setRows(next);
    update.mutate({
      id: deal.id,
      ...payloadOf(deal, next),
      ...(customerCode && needingCode(next).length > 0 ? { customerCode } : {}),
    });
  };

  const toggle = (payment: PaymentType, max?: number) => {
    if (!payment.online) {
      setRows(toggleRow(rows, payment.type, deal.currency, leftBy, max));

      return;
    }

    const left = leftBy(rows)(deal.currency);

    setInvoices(
      toggleInvoice(invoices, payment.type, left > 0 ? toAmountInput(left, deal.currency) : ''),
    );
  };

  const change = (key: string, values: Partial<PayRow>) =>
    setRows(rows.map((row) => (row.key === key ? { ...row, ...values } : row)));

  const invoiced = Object.entries(deal.payments).filter(
    ([type, amount]) => online.has(type) && amount > 0,
  ).length;

  return {
    rows,
    invoices,
    code,
    setCode,
    totals,
    balance: balanceOf(totals, paidOf(deal, online, rows)),
    problems: {
      ...problemsOf(types, rows, invoiced),
      code: code.trim() ? [] : needingCode(rows),
    },
    needsCode: needingCode(rows).length > 0,
    saving: update.isPending,
    isPressed: (type: string) =>
      rows.some((row) => row.type === type) || invoices.some((draft) => draft.type === type),
    toggle,
    setText: (key: string, text: string) => change(key, { text }),
    setCurrency: (key: string, currency: string) => change(key, { currency }),
    remove: (key: string) => setRows(rows.filter((row) => row.key !== key)),
    setInvoiceText: (type: string, text: string) =>
      setInvoices(invoices.map((draft) => (draft.type === type ? { ...draft, text } : draft))),
    dropInvoice: (type: string) => setInvoices(invoices.filter((draft) => draft.type !== type)),
    confirm: () => save(rows),
    payRest: () =>
      save(payRest(rows, totals, leftBy, (type) => Boolean(byType.get(type)?.walletId))),
  };
};

export type PayDraft = ReturnType<typeof usePayDraft>;
