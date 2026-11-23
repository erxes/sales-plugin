import type { Product } from '@erxes/core-contract';
import { useMutation } from '@tanstack/react-query';
import { useRef } from 'react';
import { useMe } from '~/lib/me.ts';
import { useMutationHandlers } from '~/lib/mutations.ts';
import type { DealDetail, DealLine } from '~/lib/types.ts';
import { orpc } from '~/orpc.ts';
import {
  currencyChange,
  type LineChange,
  type LineInput,
  lineInput,
  productChange,
} from './lineDraft.ts';
import type { LineActions } from './LineMenu.tsx';

/** The categories, branches and departments the lines are narrowed to; an empty list is any. */
export interface LineFilters {
  categoryIds: string[];
  branchIds: string[];
  departmentIds: string[];
}

export const NO_FILTERS: LineFilters = { categoryIds: [], branchIds: [], departmentIds: [] };

const within = (ids: string[], id: string | null | undefined) =>
  ids.length === 0 || (id !== null && id !== undefined && ids.includes(id));

/** The lines whose name or product code holds `search`, in the filters' categories and teams. */
export const filterLines = (
  lines: DealLine[],
  products: Map<string, Product>,
  search: string,
  filters: LineFilters,
) => {
  const needle = search.trim().toLowerCase();

  return lines.filter((line) => {
    const product = line.productId ? products.get(line.productId) : undefined;

    return (
      (!needle ||
        [line.name, product?.code].some((value) => value?.toLowerCase().includes(needle))) &&
      within(filters.categoryIds, product?.categoryId) &&
      within(filters.branchIds, line.branchId) &&
      within(filters.departmentIds, line.departmentId)
    );
  });
};

/** The products on more than one of the deal's lines, which the old sheet flagged. */
export const repeatedOf = (lines: DealLine[]) => {
  const seen = new Set<string>();
  const repeated = new Set<string>();

  for (const line of lines) {
    if (!line.productId || line.bonus) continue;

    if (seen.has(line.productId)) repeated.add(line.productId);

    seen.add(line.productId);
  }

  return repeated;
};

/**
 * What the tab does to the deal's lines: add products, change a line in place, change its
 * currency, and the row menu's actions. Each refetches the deal, its board, its coupon and its
 * vouchers, which follow the lines.
 */
export const useLineActions = (deal: DealDetail, products: Map<string, Product>) => {
  const me = useMe();

  const handlers = useMutationHandlers([
    orpc.deals.key(),
    orpc.stages.key(),
    orpc.coupons.key(),
    orpc.vouchers.key(),
  ]);

  const add = useMutation(orpc.dealLines.add.mutationOptions(handlers));

  // One change at a time, in the order typed: each replaces the whole line.
  const update = useMutation(
    orpc.dealLines.update.mutationOptions({ ...handlers, scope: { id: `deal-lines.${deal.id}` } }),
  );

  const remove = useMutation(orpc.dealLines.remove.mutationOptions(handlers));
  // What was last sent for each line until its save settles, so the next change builds on it.
  const unsaved = useRef(new Map<string, LineInput>());

  /**
   * Replaces the line with `values` on it, on top of any change still saving: a second cell typed
   * before the first saves keeps both.
   */
  const change = (line: DealLine, values: LineChange) => {
    const next = { ...(unsaved.current.get(line.id) ?? lineInput(line)), ...values };

    unsaved.current.set(line.id, next);
    update.mutate(
      { id: line.id, line: next },
      {
        onSettled: () => {
          if (unsaved.current.get(line.id) === next) unsaved.current.delete(line.id);
        },
      },
    );
  };

  const actions: LineActions = {
    changeProduct: (line, productId) => change(line, productChange(productId)),
    duplicate: (line) => add.mutate({ dealId: deal.id, lines: [lineInput(line)] }),
    remove: me.can('deal.remove_products')
      ? (lines) => remove.mutate({ dealId: deal.id, ids: lines.map((line) => line.id) })
      : undefined,
  };

  return {
    /** A line of each product, one of each; `done` once they are in. */
    add: (productIds: string[], done?: () => void) =>
      add.mutate(
        { dealId: deal.id, lines: productIds.map((productId) => ({ productId, quantity: 1 })) },
        { onSuccess: () => done?.() },
      ),
    adding: add.isPending,
    change,
    changeCurrency: (line: DealLine, currency: string) =>
      change(
        line,
        currencyChange(
          line,
          currency,
          line.productId ? products.get(line.productId)?.currency : undefined,
        ),
      ),
    actions,
    removing: remove.isPending,
  };
};
