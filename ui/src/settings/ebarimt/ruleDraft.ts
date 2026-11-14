import type { ProductRule, RuleInput, TaxType } from '../../lib/types.ts';

/** The rule form: both kinds' fields, so switching kind keeps what was typed. */
export type RuleDraft = {
  title: string;
  kind: RuleInput['kind'];
  productIds: string[];
  categoryIds: string[];
  excludeProductIds: string[];
  excludeCategoryIds: string[];
  stageIds: string[];
  taxType: TaxType;
  taxCode: string;
  taxPercent: number;
};

export const ruleDraftOf = (rule?: ProductRule): RuleDraft => ({
  title: rule?.title ?? '',
  kind: rule?.kind ?? 'vat',
  productIds: rule?.productIds ?? [],
  categoryIds: rule?.categoryIds ?? [],
  excludeProductIds: rule?.excludeProductIds ?? [],
  excludeCategoryIds: rule?.excludeCategoryIds ?? [],
  stageIds: rule?.stageIds ?? [],
  taxType: rule?.taxType ?? 'VAT_FREE',
  taxCode: rule?.taxCode ?? '',
  taxPercent: rule?.taxPercent ?? 0,
});

/** What the API takes: a `vat` rule sets a tax type and code, a `ctax` rule a percent. */
export const ruleInputOf = ({ taxType, taxCode, taxPercent, ...draft }: RuleDraft): RuleInput =>
  draft.kind === 'vat'
    ? { ...draft, kind: 'vat', taxType, taxCode: taxCode.trim() || null }
    : { ...draft, kind: 'ctax', taxPercent };
