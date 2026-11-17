import { IconPlus } from '@tabler/icons-react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Button, PageContainer } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { SettingsTable } from '~/components/SettingsTable.tsx';
import { EmptyState } from '~/components/States.tsx';
import { paths } from '~/layout/paths.ts';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { useMe } from '~/lib/me.ts';
import { useMutationHandlers } from '~/lib/mutations.ts';
import type { ProductRule } from '~/lib/types.ts';
import { orpc } from '~/orpc.ts';
import { useEbarimtLabels } from '@/ebarimt/labels.ts';
import { EbarimtHeader } from './EbarimtHeader.tsx';

/** `/sales/settings/ebarimt/rules`: VAT and city tax exceptions by product or category. */
export const RulesPage = () => {
  const { t } = useTranslation('sales');
  const canChange = useMe().can('ebarimt.manage');
  const labels = useEbarimtLabels();
  const rules = useQuery(orpc.ebarimtRules.list.queryOptions());
  const all = rules.data ?? [];
  const navigate = useNavigate();
  const open = (id: string) => void navigate(paths.settingsEbarimtRule(id));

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

  const add = canChange ? () => open('new') : undefined;
  const rows = all.map((rule) => ({ id: rule.id, title: rule.title, detail: detailOf(rule) }));

  return (
    <PageContainer>
      <EbarimtHeader
        title={t('tax-rules', 'Tax rules')}
        addLabel={t('add-rule', 'Add rule')}
        onAdd={add}
      />
      <SettingsTable
        tableId="sales_ebarimt_rules"
        rows={rows}
        count={t('rule-count', '{{count}} rules', {
          count: rows.length,
          defaultValue_one: '{{count}} rule',
        })}
        canChange={canChange}
        nameLabel={t('title', 'Title')}
        detailLabel={t('tax', 'Tax')}
        onOpen={open}
        onRemove={(id) => remove.mutate({ id })}
        loading={rules.isPending}
        error={rules.error}
        retry={() => void rules.refetch()}
        empty={
          <EmptyState
            icon={<FIELD_ICONS.tax />}
            title={t('no-rules', 'No tax rules yet')}
            description={t(
              'rules-hint',
              'Products these rules cover are taxed differently from the settings.',
            )}
            action={
              add && (
                <Button onClick={add}>
                  <IconPlus />
                  {t('add-rule', 'Add rule')}
                </Button>
              )
            }
          />
        }
      />
    </PageContainer>
  );
};
