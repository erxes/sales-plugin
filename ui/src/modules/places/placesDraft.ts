import type { Client } from '@sales/api';
import { z } from 'zod';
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

/** The tab each field of the form is on. */
export const PLACE_FIELD_TABS: Record<
  keyof PlacesDraft,
  'stage' | 'packages' | 'places' | 'slips'
> = {
  pipelineId: 'stage',
  stageId: 'stage',
  packageField: 'packages',
  split: 'packages',
  places: 'places',
  print: 'slips',
};

export const blankScope: Scope = {
  categoryIds: [],
  tagIds: [],
  viewIds: [],
  excludeCategoryIds: [],
  excludeTagIds: [],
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
  tagIds,
  viewIds,
  excludeCategoryIds,
  excludeTagIds,
  excludeProductIds,
  ...rule
}: PlaceRule): PlaceDraft => ({
  ...rule,
  scope: { categoryIds, tagIds, viewIds, excludeCategoryIds, excludeTagIds, excludeProductIds },
});

export const placesDraftOf = (config?: StagePlaces): PlacesDraft => ({
  pipelineId: config?.pipelineId ?? null,
  stageId: config?.stageId ?? '',
  packageField: config?.packageField ?? '',
  split: config?.split ?? null,
  places: (config?.places ?? []).map(draftOfPlace),
  print: config?.print ?? null,
});

/** The stage's rules as the API takes them, for Save and for trying them. */
export const rulesInputOf = (draft: PlacesDraft) => ({
  packageField: draft.packageField.trim() || null,
  split: draft.split,
  places: draft.places.map(({ scope, ...rule }) => ({ ...rule, ...scope })),
});

/** What the API takes; a slip group that names no branch or department prints nothing, so it goes. */
export const placesInputOf = (draft: PlacesDraft): PlacesInput => ({
  stageId: draft.stageId,
  ...rulesInputOf(draft),
  print: draft.print && {
    ...draft.print,
    groups: draft.print.groups.filter((group) => group.branchId || group.departmentId),
  },
});

/** Whether a value can be above `above` and below `below` at once. */
const leavesRoom = (above: number | null, below: number | null) =>
  above === null || below === null || above < below;

/** The words the form's checks say, in the member's language. */
export type PlacesMessages = {
  stage: string;
  place: string;
  quantity: string;
  price: string;
};

/** What the form checks before Save, each under its field: as the API refuses them. */
export const placesSchema = (messages: PlacesMessages) =>
  z.object({
    stageId: z.string().min(1, messages.stage),
    places: z.array(
      z
        .object({
          branchId: z.string().nullable(),
          departmentId: z.string().nullable(),
          moreThanQuantity: z.number().nullable(),
          lessThanQuantity: z.number().nullable(),
          moreThanPrice: z.number().nullable(),
          lessThanPrice: z.number().nullable(),
        })
        .refine((rule) => rule.branchId || rule.departmentId, {
          message: messages.place,
          path: ['branchId'],
        })
        .refine((rule) => leavesRoom(rule.moreThanQuantity, rule.lessThanQuantity), {
          message: messages.quantity,
          path: ['lessThanQuantity'],
        })
        .refine((rule) => leavesRoom(rule.moreThanPrice, rule.lessThanPrice), {
          message: messages.price,
          path: ['lessThanPrice'],
        }),
    ),
  });
