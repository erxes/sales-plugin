import { useMutation } from '@tanstack/react-query';
import { Input } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FormRow, FormSection, FormSheet } from '~/components/FormSheet.tsx';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { ScopeFields } from '~/components/ScopeFields.tsx';
import { useMutationHandlers } from '~/lib/mutations.ts';
import type { ProductRule } from '~/lib/types.ts';
import { client, orpc } from '~/orpc.ts';
import { type RuleDraft, ruleDraftOf, ruleInputOf } from './ruleDraft.ts';
import { RuleTaxFields } from './RuleTaxFields.tsx';

/** Adds or changes a rule that taxes some products differently (`?rule=new|<id>`). */
export const RuleSheet = ({ rule, onClose }: { rule?: ProductRule; onClose: () => void }) => {
  const { t } = useTranslation('sales');
  const [draft, setDraft] = useState(() => ruleDraftOf(rule));
  const set = (patch: Partial<RuleDraft>) => setDraft((current) => ({ ...current, ...patch }));

  const save = useMutation({
    ...useMutationHandlers([orpc.ebarimtRules.key()], onClose),
    mutationFn: (input: RuleDraft) =>
      rule
        ? client.ebarimtRules.update({ id: rule.id, rule: ruleInputOf(input) })
        : client.ebarimtRules.create(ruleInputOf(input)),
  });

  const covers = draft.productIds.length > 0 || draft.categoryIds.length > 0;

  return (
    <FormSheet
      size="xl"
      title={rule ? rule.title : t('new-rule', 'New rule')}
      saving={save.isPending}
      canSave={covers && Boolean(draft.title.trim())}
      onSave={() => save.mutate(draft)}
      onClose={onClose}
    >
      <FormRow id="rule-title" label={t('title', 'Title')} icon={FIELD_ICONS.name} required>
        <Input
          id="rule-title"
          required
          maxLength={200}
          value={draft.title}
          onChange={(event) => set({ title: event.target.value })}
        />
      </FormRow>
      <RuleTaxFields draft={draft} set={set} />
      <FormSection title={t('rule-scope-title', 'Products')}>
        <ScopeFields value={draft} onChange={set} />
        {!covers && (
          <p className="text-xs text-muted-foreground">
            {t('rule-needs-scope', 'Pick products or categories the rule applies to.')}
          </p>
        )}
      </FormSection>
    </FormSheet>
  );
};
