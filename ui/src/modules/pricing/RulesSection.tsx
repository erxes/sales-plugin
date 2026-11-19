import { IconPlus } from '@tabler/icons-react';
import { Button } from 'erxes-ui';
import { useFieldArray, useFormContext } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { SettingsSection } from '~/components/SettingsPage.tsx';
import { blankDiscount, type PlanDraft } from './draft.ts';
import { type RuleList, RuleRow } from './RuleRow.tsx';

const blankRule = (list: RuleList) => {
  switch (list) {
    case 'priceRules':
    case 'quantityRules':
      return { ...blankDiscount, type: 'minimum' as const, value: 1 };
    case 'expiryRules':
      return { ...blankDiscount, type: 'day' as const, value: 1 };
    case 'conditionRules':
      return { ...blankDiscount, conditionCode: '' };
  }
};

/** One list of rules, each added and removed here. */
const Rules = ({ list }: { list: RuleList }) => {
  const { t } = useTranslation('sales');
  const { control } = useFormContext<PlanDraft>();
  const { fields, append, remove } = useFieldArray({ control, name: list });

  return (
    <div className="flex flex-col gap-2">
      {fields.map((field, index) => (
        <RuleRow key={field.id} list={list} index={index} onRemove={() => remove(index)} />
      ))}
      <Button
        type="button"
        variant="secondary"
        className="self-start"
        onClick={() => append(blankRule(list))}
      >
        <IconPlus />
        {t('add-rule', 'Add rule')}
      </Button>
    </div>
  );
};

/**
 * The plan's gates: a list with rules holds only when one of them does, and the best that
 * holds gives. A line sold under a product condition is priced by that condition's rule alone.
 */
export const RulesSection = () => {
  const { t } = useTranslation('sales');

  const lists: { list: RuleList; title: string; description: string }[] = [
    {
      list: 'priceRules',
      title: t('price-rules', 'By total'),
      description: t('price-rules-hint', "Holds on the purchase's total."),
    },
    {
      list: 'quantityRules',
      title: t('quantity-rules', 'By quantity'),
      description: t(
        'quantity-rules-hint',
        "Holds on the line's quantity; every discounts each whole multiple.",
      ),
    },
    {
      list: 'expiryRules',
      title: t('expiry-rules', 'By age'),
      description: t(
        'expiry-rules-hint',
        'Holds once the product is older than this since it was made.',
      ),
    },
    {
      list: 'conditionRules',
      title: t('condition-rules', 'By condition'),
      description: t(
        'condition-rules-hint',
        'A line sold under this product condition is priced by this rule alone.',
      ),
    },
  ];

  return lists.map(({ list, title, description }) => (
    <SettingsSection key={list} title={title} description={description}>
      <Rules list={list} />
    </SettingsSection>
  ));
};
