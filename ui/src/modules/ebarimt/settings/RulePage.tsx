import { useMutation, useQuery } from '@tanstack/react-query';
import { useForm, useFormContext } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { useNavigate, useParams } from 'react-router-dom';
import { z } from 'zod';
import { ScopeFields } from '~/components/ScopeFields.tsx';
import { SettingField, TextSetting } from '~/components/SettingsFields.tsx';
import { SettingsForm, SettingsSection } from '~/components/SettingsPage.tsx';
import { EmptyState } from '~/components/States.tsx';
import { paths } from '~/layout/paths.ts';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { checkWith } from '~/lib/formCheck.ts';
import { useMe } from '~/lib/me.ts';
import { useMutationHandlers } from '~/lib/mutations.ts';
import type { ProductRule } from '~/lib/types.ts';
import { client, orpc } from '~/orpc.ts';
import { EbarimtPage } from './EbarimtHeader.tsx';
import { type RuleDraft, ruleDraftOf, ruleInputOf } from './ruleDraft.ts';
import { RuleTaxFields } from './RuleTaxFields.tsx';

const useSchema = () => {
  const { t } = useTranslation('sales');

  return z.object({
    title: z.string().trim().min(1, t('title-needed', 'A title is needed')),
    taxPercent: z.number(t('percent-needed', 'A percent')).min(0).max(100).nullable(),
    scope: z
      .object({ productIds: z.array(z.string()), categoryIds: z.array(z.string()) })
      .refine((scope) => scope.productIds.length > 0 || scope.categoryIds.length > 0, {
        message: t('rule-needs-scope', 'Pick products or categories the rule applies to.'),
      }),
  });
};

const Fields = () => {
  const { t } = useTranslation('sales');
  const { control } = useFormContext<RuleDraft>();

  return (
    <>
      <SettingsSection
        title={t('tax', 'Tax')}
        description={t('rule-tax-hint', 'The tax these products get instead of the settings.')}
      >
        <TextSetting control={control} name="title" label={t('title', 'Title')} />
        <RuleTaxFields />
      </SettingsSection>
      <SettingsSection
        title={t('rule-scope-title', 'Products')}
        description={t('rule-scope-hint', 'The products and categories the rule covers.')}
      >
        <SettingField control={control} name="scope">
          {(field) => (
            <ScopeFields
              value={field.value}
              onChange={(patch) => field.onChange({ ...field.value, ...patch })}
            />
          )}
        </SettingField>
      </SettingsSection>
    </>
  );
};

const RuleForm = ({ rule, canChange }: { rule?: ProductRule; canChange: boolean }) => {
  const navigate = useNavigate();

  const form = useForm<RuleDraft>({
    defaultValues: ruleDraftOf(rule),
    resolver: checkWith(useSchema()),
  });

  const save = useMutation({
    ...useMutationHandlers(
      [orpc.ebarimtRules.key()],
      () => void navigate(paths.settingsEbarimtRules),
    ),
    mutationFn: (input: RuleDraft) =>
      rule
        ? client.ebarimtRules.update({ id: rule.id, rule: ruleInputOf(input) })
        : client.ebarimtRules.create(ruleInputOf(input)),
  });

  return (
    <SettingsForm
      form={form}
      canChange={canChange}
      isNew={!rule}
      saving={save.isPending}
      onSave={(values) => save.mutate(values)}
    >
      <Fields />
    </SettingsForm>
  );
};

/** `/sales/settings/ebarimt/rules/:id` (`new` for a blank one): a rule that taxes some products differently. */
export const RulePage = () => {
  const { t } = useTranslation('sales');
  const { id = 'new' } = useParams();
  const canChange = useMe().can('ebarimt.manage');
  const rules = useQuery(orpc.ebarimtRules.list.queryOptions());
  const rule = rules.data?.find((each) => each.id === id);

  return (
    <EbarimtPage
      title={rule?.title ?? t('new-rule', 'New rule')}
      icon={FIELD_ICONS.tax}
      query={rules}
    >
      {id === 'new' || rule ? (
        <RuleForm key={rule?.updatedAt.toString() ?? 'new'} rule={rule} canChange={canChange} />
      ) : (
        <EmptyState icon={<FIELD_ICONS.tax />} title={t('not-found', 'Not found')} />
      )}
    </EbarimtPage>
  );
};
