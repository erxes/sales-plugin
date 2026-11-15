import type { Client } from '@sales/api';
import type { PlaceRule, PrintRule, StagePlaces } from '../../lib/types.ts';

type PlacesInput = Parameters<Client['places']['save']>[0];

/** A rule in the form, with a key that stays while rules move or go. */
export type KeyedRule = { key: string; rule: PlaceRule };

/** The dialog's form: empty text for no package field, keyed rules. */
export type PlacesDraft = {
  stageId: string;
  packageField: string;
  split: StagePlaces['split'];
  places: KeyedRule[];
  print: PrintRule | null;
};

export const blankScope: NonNullable<StagePlaces['split']> = {
  categoryIds: [],
  excludeCategoryIds: [],
  excludeProductIds: [],
};

export const blankPrint: PrintRule = { headerText: '', footerText: '', groups: [] };

const keyed = (rule: PlaceRule): KeyedRule => ({ key: crypto.randomUUID(), rule });

export const blankPlace = (): KeyedRule =>
  keyed({
    ...blankScope,
    branchId: null,
    departmentId: null,
    moreThanQuantity: null,
    lessThanQuantity: null,
    moreThanPrice: null,
    lessThanPrice: null,
    packages: null,
  });

export const placesDraftOf = (config?: StagePlaces): PlacesDraft => ({
  stageId: config?.stageId ?? '',
  packageField: config?.packageField ?? '',
  split: config?.split ?? null,
  places: (config?.places ?? []).map(keyed),
  print: config?.print ?? null,
});

/** What the API takes; a rule that names no branch or department places nothing, so it goes. */
export const placesInputOf = (draft: PlacesDraft): PlacesInput => ({
  stageId: draft.stageId,
  packageField: draft.packageField.trim() || null,
  split: draft.split,
  places: draft.places.flatMap(({ rule }) => (rule.branchId || rule.departmentId ? [rule] : [])),
  print: draft.print && {
    ...draft.print,
    groups: draft.print.groups.filter((group) => group.branchId || group.departmentId),
  },
});
