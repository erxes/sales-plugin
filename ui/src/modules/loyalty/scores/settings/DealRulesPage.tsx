import { IconPlus, IconRoute } from '@tabler/icons-react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Button } from 'erxes-ui';
import { useFieldArray, useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { SettingsForm, SettingsPage, SettingsSection } from '~/components/SettingsPage.tsx';
import { useMe } from '~/lib/me.ts';
import { useMutationHandlers } from '~/lib/mutations.ts';
import { useOrgCurrency } from '~/lib/people.ts';
import { client, orpc } from '~/orpc.ts';
import type { DealRule } from '../labels.ts';
import { blankRule, type RulesDraft, rulesDraftOf, rulesInputOf } from './dealRuleDraft.ts';
import { DealRuleEditor } from './DealRuleEditor.tsx';

const Editor = ({
  rules,
  currency,
  canChange,
}: {
  rules: DealRule[];
  currency: string;
  canChange: boolean;
}) => {
  const { t } = useTranslation('sales');
  const form = useForm<RulesDraft>({ defaultValues: rulesDraftOf(rules) });
  const list = useFieldArray({ control: form.control, name: 'rules' });

  const save = useMutation({
    ...useMutationHandlers([orpc.loyaltyDealRules.key()]),
    mutationFn: (draft: RulesDraft) => client.loyaltyDealRules.save({ rules: rulesInputOf(draft) }),
  });

  const section = (gives: 'points' | 'tier') => (
    <SettingsSection
      title={
        gives === 'points'
          ? t('deals-earn-points', 'Where deals earn points')
          : t('deals-set-tiers', 'Where deals set tiers')
      }
      description={
        gives === 'points'
          ? t(
              'deals-earn-points-hint',
              'A deal earns the campaign’s points in its earning stages and gives them back in its refund stages. For one campaign, the narrowest rule reaching a stage counts.',
            )
          : t(
              'deals-set-tiers-hint',
              'A deal in its stages sets the customer’s tier by its amount. The narrowest rule reaching a stage counts.',
            )
      }
    >
      {list.fields.map((rule, index) =>
        rule.gives === gives ? (
          <DealRuleEditor
            key={rule.id}
            index={index}
            canChange={canChange}
            currency={currency}
            onRemove={() => list.remove(index)}
          />
        ) : null,
      )}
      {canChange && (
        <Button
          variant="outline"
          className="self-start"
          onClick={() => list.append(blankRule(gives))}
        >
          <IconPlus />
          {gives === 'points'
            ? t('add-points-rule', 'Add points rule')
            : t('add-tier-rule', 'Add tier rule')}
        </Button>
      )}
    </SettingsSection>
  );

  return (
    <SettingsForm
      form={form}
      canChange={canChange}
      isNew={false}
      saving={save.isPending}
      onSave={(values) => save.mutate(values)}
    >
      {section('points')}
      {section('tier')}
    </SettingsForm>
  );
};

/** `/sales/settings/loyalty/deal-rules`: where deals earn and give back points, and set tiers. */
export const DealRulesPage = () => {
  const { t } = useTranslation('sales');
  const canChange = useMe().can('loyalty_campaign.manage');
  const currency = useOrgCurrency();
  const rules = useQuery(orpc.loyaltyDealRules.list.queryOptions());

  return (
    <SettingsPage
      parent={{ label: t('loyalty', 'Loyalty') }}
      title={t('deal-loyalty-rules', 'Deal points and tiers')}
      icon={IconRoute}
      query={rules}
    >
      {rules.data && currency && (
        <Editor
          key={rules.dataUpdatedAt}
          rules={rules.data}
          currency={currency}
          canChange={canChange}
        />
      )}
    </SettingsPage>
  );
};
