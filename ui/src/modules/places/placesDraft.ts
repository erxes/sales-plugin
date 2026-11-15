import type { Client } from '@sales/api';
import type { StageChoice } from '~/components/StagePicker.tsx';
import type { PlaceRule, PrintRule, StagePlaces } from '~/lib/types.ts';

type PlacesInput = Parameters<Client['places']['save']>[0];

type Scope = NonNullable<StagePlaces['split']>;

/** A place rule in the form: its products as one field. */
export type PlaceDraft = Omit<PlaceRule, keyof Scope> & { scope: Scope };

/** The form: empty text for no package field, each rule's products as one field. */
export type PlacesDraft = StageChoice & {
  packageField: string;
  split: StagePlaces['split'];
  places: PlaceDraft[];
  print: PrintRule | null;
};

export const blankScope: Scope = {
  categoryIds: [],
  excludeCategoryIds: [],
  excludeProductIds: [],
};

export const blankPrint: PrintRule = { headerText: '', footerText: '', groups: [] };

export const blankPlace = (): PlaceDraft => ({
  scope: blankScope,
  branchId: null,
  departmentId: null,
  moreThanQuantity: null,
  lessThanQuantity: null,
  moreThanPrice: null,
  lessThanPrice: null,
  packages: null,
});

const draftOfPlace = ({
  categoryIds,
  excludeCategoryIds,
  excludeProductIds,
  ...rule
}: PlaceRule): PlaceDraft => ({
  ...rule,
  scope: { categoryIds, excludeCategoryIds, excludeProductIds },
});

export const placesDraftOf = (config?: StagePlaces): PlacesDraft => ({
  pipelineId: config?.pipelineId ?? null,
  stageId: config?.stageId ?? '',
  packageField: config?.packageField ?? '',
  split: config?.split ?? null,
  places: (config?.places ?? []).map(draftOfPlace),
  print: config?.print ?? null,
});

/** What the API takes; a rule that names no branch or department places nothing, so it goes. */
export const placesInputOf = (draft: PlacesDraft): PlacesInput => ({
  stageId: draft.stageId,
  packageField: draft.packageField.trim() || null,
  split: draft.split,
  places: draft.places.flatMap(({ scope, ...rule }) =>
    rule.branchId || rule.departmentId ? [{ ...rule, ...scope }] : [],
  ),
  print: draft.print && {
    ...draft.print,
    groups: draft.print.groups.filter((group) => group.branchId || group.departmentId),
  },
});
