import { useMutation, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useMe } from '../../lib/me.ts';
import { useEbarimtLabels } from '../../ebarimt/labels.ts';
import { useMutationHandlers } from '../../lib/mutations.ts';
import type { ProductRule } from '../../lib/types.ts';
import { orpc } from '../../orpc.ts';
import { RuleDialog } from './RuleDialog.tsx';
import { SettingsList, SettingsRow } from '../../components/SettingsList.tsx';

/** VAT and city tax exceptions by product or category. */
export const Rules = () => {
  const { t } = useTranslation('sales');
  const canChange = useMe().can('ebarimt.manage');
  const labels = useEbarimtLabels();
  const rules = useQuery(orpc.ebarimtRules.list.queryOptions());
  const [editing, setEditing] = useState<{ rule?: ProductRule } | null>(null);

  const remove = useMutation(
    orpc.ebarimtRules.remove.mutationOptions(useMutationHandlers([orpc.ebarimtRules.key()])),
  );

  const detailOf = (rule: ProductRule) =>
    [
      rule.kind === 'vat'
        ? `${rule.taxType ? labels.taxType[rule.taxType] : ''}${rule.taxCode ? ` ${rule.taxCode}` : ''}`
        : t('city-tax-at', 'City tax {{percent}}%', { percent: rule.taxPercent ?? 0 }),
      t('rule-scope', '{{products}} products, {{categories}} categories', {
        products: rule.productIds.length,
        categories: rule.categoryIds.length,
      }),
    ].join(' · ');

  return (
    <>
      <SettingsList
        canChange={canChange}
        hint={t(
          'rules-hint',
          'Products these rules cover are taxed differently from the settings.',
        )}
        addLabel={t('add-rule', 'Add rule')}
        onAdd={() => setEditing({})}
        loading={rules.isPending}
        error={rules.error}
        retry={() => void rules.refetch()}
        empty={rules.data?.length === 0 ? t('no-rules', 'No tax rules yet.') : null}
      >
        {rules.data?.map((rule) => (
          <SettingsRow
            canChange={canChange}
            key={rule.id}
            title={rule.title}
            detail={detailOf(rule)}
            onEdit={() => setEditing({ rule })}
            onRemove={() => remove.mutate({ id: rule.id })}
          />
        ))}
      </SettingsList>
      {editing && <RuleDialog rule={editing.rule} onClose={() => setEditing(null)} />}
    </>
  );
};
