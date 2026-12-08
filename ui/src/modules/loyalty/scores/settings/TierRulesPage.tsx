import { IconPlus, IconStairsUp } from '@tabler/icons-react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Button } from 'erxes-ui';
import { useFieldArray, useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { z } from 'zod';
import { SettingsForm, SettingsPage, SettingsSection } from '~/components/SettingsPage.tsx';
import { checkWith } from '~/lib/formCheck.ts';
import { useMe } from '~/lib/me.ts';
import { useMutationHandlers } from '~/lib/mutations.ts';
import { useOrgCurrency } from '~/lib/people.ts';
import { client, orpc } from '~/orpc.ts';
import type { DealRule } from '@/loyalty/scores/labels.ts';
import { ProgramsLink } from '@/loyalty/programs.tsx';
import { DealRuleEditor } from './DealRuleEditor.tsx';
import {
  blankRule,
  ruleDraftOf,
  type RulesDraft,
  tierRulesOf,
  useRuleSchema,
} from './dealRuleDraft.ts';

const TierRulesForm = ({
  rules,
  currency,
  canChange,
}: {
  rules: DealRule[];
  currency: string;
  canChange: boolean;
}) => {
  const { t } = useTranslation('sales');

  const form = useForm<RulesDraft>({
    defaultValues: { rules: rules.map(ruleDraftOf) },
    resolver: checkWith(z.object({ rules: z.array(useRuleSchema('tier')) })),
  });

  const list = useFieldArray({ control: form.control, name: 'rules' });

  const save = useMutation({
    ...useMutationHandlers([orpc.loyaltyDealRules.key()]),
    mutationFn: (draft: RulesDraft) =>
      client.loyaltyDealRules.saveTiers({ rules: tierRulesOf(draft.rules) }),
  });

  return (
    <SettingsForm
      form={form}
      canChange={canChange}
      isNew={false}
      saving={save.isPending}
      onSave={(values) => save.mutate(values)}
    >
      <SettingsSection
        title={t('tier-rules', 'Tiers by deal amount')}
        description={t(
          'tier-rules-hint',
          'A deal entering these stages sets its customer’s tier in the programme by the deal’s amount, or its company’s without a customer. Where rules overlap, the narrowest counts.',
        )}
        action={
          canChange && (
            <Button variant="outline" size="sm" onClick={() => list.append(blankRule())}>
              <IconPlus />
              {t('add-tier-rule', 'Add tier rule')}
            </Button>
          )
        }
      >
        {list.fields.map((rule, index) => (
          <DealRuleEditor
            key={rule.id}
            gives="tier"
            index={index}
            canChange={canChange}
            currency={currency}
            onRemove={() => list.remove(index)}
          />
        ))}
        {!list.fields.length && (
          <p className="text-sm text-muted-foreground">
            {t('no-tier-rules', 'No deal sets a tier yet.')}
          </p>
        )}
        <p className="text-sm text-muted-foreground">
          {t(
            'tiers-over-time-hint',
            'To set tiers by the points owners earn, in all or over recent months, give the programme’s tiers minimum points instead.',
          )}{' '}
          <ProgramsLink />
        </p>
      </SettingsSection>
    </SettingsForm>
  );
};

/** `/sales/settings/loyalty/tier-rules`: the deal stages that set a programme's tier by the deal's amount. */
export const TierRulesPage = () => {
  const { t } = useTranslation('sales');
  const canChange = useMe().can('loyalty_campaign.manage');
  const currency = useOrgCurrency();
  const rules = useQuery(orpc.loyaltyDealRules.list.queryOptions());
  const tierRules = rules.data?.filter((rule) => rule.programId);

  return (
    <SettingsPage
      parent={{ label: t('loyalty', 'Loyalty') }}
      title={t('tier-rules', 'Tiers by deal amount')}
      icon={IconStairsUp}
      query={rules}
    >
      {tierRules && currency && (
        <TierRulesForm
          key={rules.dataUpdatedAt}
          rules={tierRules}
          currency={currency}
          canChange={canChange}
        />
      )}
    </SettingsPage>
  );
};
