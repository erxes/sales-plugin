import { useMutation } from '@tanstack/react-query';
import { Button, Dialog, Input, Spinner } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Field } from '../../components/Field.tsx';
import { ScopeFields } from '../../components/ScopeFields.tsx';
import { useMutationHandlers } from '../../lib/mutations.ts';
import type { ProductRule } from '../../lib/types.ts';
import { client, orpc } from '../../orpc.ts';
import { type RuleDraft, ruleDraftOf, ruleInputOf } from './ruleDraft.ts';
import { RuleTaxFields } from './RuleTaxFields.tsx';

/** Adds or changes a rule that taxes some products differently. */
export const RuleDialog = ({ rule, onClose }: { rule?: ProductRule; onClose: () => void }) => {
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
  const title = rule ? t('edit-rule', 'Edit rule') : t('new-rule', 'New rule');

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <Dialog.Content className="max-h-screen max-w-2xl overflow-y-auto">
        <Dialog.Header>
          <Dialog.Title>{title}</Dialog.Title>
          <Dialog.Description className="sr-only">{title}</Dialog.Description>
        </Dialog.Header>
        <form
          className="flex flex-col gap-5"
          onSubmit={(event) => {
            event.preventDefault();

            if (covers && draft.title.trim()) save.mutate(draft);
          }}
        >
          <Field id="rule-title" label={t('title', 'Title')}>
            <Input
              id="rule-title"
              required
              maxLength={200}
              value={draft.title}
              onChange={(event) => set({ title: event.target.value })}
            />
          </Field>
          <RuleTaxFields draft={draft} set={set} />
          <ScopeFields value={draft} onChange={set} />
          {!covers && (
            <p className="text-xs text-muted-foreground">
              {t('rule-needs-scope', 'Pick products or categories the rule applies to.')}
            </p>
          )}
          <Dialog.Footer>
            <Button type="button" variant="outline" onClick={onClose}>
              {t('cancel', 'Cancel')}
            </Button>
            <Button type="submit" disabled={save.isPending || !covers || !draft.title.trim()}>
              {save.isPending && <Spinner size="sm" />}
              {t('save', 'Save')}
            </Button>
          </Dialog.Footer>
        </form>
      </Dialog.Content>
    </Dialog>
  );
};
