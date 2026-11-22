import { IconPlus } from '@tabler/icons-react';
import { Button, DropdownMenu } from 'erxes-ui';
import { useFieldArray, useFormContext } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { SettingsSection } from '~/components/SettingsPage.tsx';
import { blankDiscount, type PlanDraft } from './draft.ts';
import { type RuleList, RuleRow } from './RuleRow.tsx';

const LISTS: RuleList[] = ['priceRules', 'quantityRules', 'expiryRules', 'conditionRules'];

const useKinds = () => {
  const { t } = useTranslation('sales');

  return {
    priceRules: {
      title: t('price-rules', 'Purchase total'),
      hint: t('price-rules-hint', "Holds on the purchase's total."),
    },
    quantityRules: {
      title: t('quantity-rules', 'Line quantity'),
      hint: t(
        'quantity-rules-hint',
        'Holds on how many of the product; "every" gives per whole multiple.',
      ),
    },
    expiryRules: {
      title: t('expiry-rules', 'Product age'),
      hint: t('expiry-rules-hint', 'Holds once the product is older than this since it was made.'),
    },
    conditionRules: {
      title: t('condition-rules', 'Product condition'),
      hint: t(
        'condition-rules-hint',
        'A line sold under this condition is priced by its rule alone, in place of the plan.',
      ),
    },
  };
};

/**
 * When the plan gives: conditions on the purchase's total, a line's quantity, the product's age
 * or the condition it is sold under. Of one kind, one must hold and the best one gives; every
 * kind with conditions must hold. None: the plan gives on every line it prices.
 */
export const RulesSection = () => {
  const { t } = useTranslation('sales');
  const { control } = useFormContext<PlanDraft>();
  const kinds = useKinds();

  const arrays = {
    priceRules: useFieldArray({ control, name: 'priceRules' }),
    quantityRules: useFieldArray({ control, name: 'quantityRules' }),
    expiryRules: useFieldArray({ control, name: 'expiryRules' }),
    conditionRules: useFieldArray({ control, name: 'conditionRules' }),
  };

  const used = LISTS.filter((list) => arrays[list].fields.length > 0);

  /** A new rule of the kind, holding from 1 and giving the plan's own discount. */
  const add = (list: RuleList) => {
    switch (list) {
      case 'priceRules':
        return arrays.priceRules.append({ ...blankDiscount, type: 'minimum', value: 1 });
      case 'quantityRules':
        return arrays.quantityRules.append({ ...blankDiscount, type: 'minimum', value: 1 });
      case 'expiryRules':
        return arrays.expiryRules.append({ ...blankDiscount, type: 'day', value: 1 });
      case 'conditionRules':
        return arrays.conditionRules.append({ ...blankDiscount, conditionCode: '' });
    }
  };

  return (
    <SettingsSection
      title={t('only-when', 'Only when')}
      description={t(
        'only-when-hint',
        'Of one kind, one condition must hold and the best one gives; every kind here must hold.',
      )}
    >
      {used.length === 0 && (
        <p className="text-sm text-muted-foreground">
          {t('no-plan-rules', 'No conditions: the plan gives on every line it prices.')}
        </p>
      )}
      {used.map((list) => (
        <div key={list} className="flex flex-col gap-2">
          <div>
            <h3 className="text-sm font-medium">{kinds[list].title}</h3>
            <p className="text-xs text-muted-foreground">{kinds[list].hint}</p>
          </div>
          {arrays[list].fields.map((field, index) => (
            <RuleRow
              key={field.id}
              list={list}
              index={index}
              onRemove={() => arrays[list].remove(index)}
            />
          ))}
        </div>
      ))}
      <DropdownMenu>
        <DropdownMenu.Trigger
          render={<Button type="button" variant="secondary" className="self-start" />}
        >
          <IconPlus />
          {t('add-condition', 'Add condition')}
        </DropdownMenu.Trigger>
        <DropdownMenu.Content align="start">
          {LISTS.map((list) => (
            <DropdownMenu.Item key={list} onClick={() => add(list)}>
              {kinds[list].title}
            </DropdownMenu.Item>
          ))}
        </DropdownMenu.Content>
      </DropdownMenu>
    </SettingsSection>
  );
};
