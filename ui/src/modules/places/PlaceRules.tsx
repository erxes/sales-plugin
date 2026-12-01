import { IconArrowDown, IconArrowUp, IconCopy, IconPlus, IconTrash } from '@tabler/icons-react';
import { Button, Collapsible } from 'erxes-ui';
import { useState } from 'react';
import { useFieldArray, useFormContext, useFormState, useWatch } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { ScopeFields } from '~/components/ScopeFields.tsx';
import { SettingField } from '~/components/SettingsFields.tsx';
import { SettingsSection } from '~/components/SettingsPage.tsx';
import { useMe } from '~/lib/me.ts';
import { blankPlace, type PlacesDraft } from './placesDraft.ts';
import { RuleLimits, RulePlace } from './RuleFields.tsx';
import { useRuleSummary } from './ruleSummary.ts';

type Moves = {
  onMove: (to: number) => void;
  onCopy: () => void;
  onRemove: () => void;
};

/** Moving the rule up or down, copying it below itself, and taking it out. */
const RuleActions = ({
  index,
  count,
  title,
  onMove,
  onCopy,
  onRemove,
}: Moves & { index: number; count: number; title: string }) => {
  const { t } = useTranslation('sales');

  const actions = [
    {
      label: t('move-up', 'Move {{name}} up', { name: title }),
      icon: IconArrowUp,
      disabled: index === 0,
      run: () => onMove(index - 1),
    },
    {
      label: t('move-down', 'Move {{name}} down', { name: title }),
      icon: IconArrowDown,
      disabled: index === count - 1,
      run: () => onMove(index + 1),
    },
    {
      label: t('duplicate-named', 'Duplicate {{name}}', { name: title }),
      icon: IconCopy,
      disabled: false,
      run: onCopy,
    },
    {
      label: t('remove-named', 'Remove {{name}}', { name: title }),
      icon: IconTrash,
      disabled: false,
      run: onRemove,
    },
  ];

  return actions.map((action) => (
    <Button
      key={action.label}
      type="button"
      variant="ghost"
      size="icon"
      aria-label={action.label}
      title={action.label}
      disabled={action.disabled}
      onClick={action.run}
    >
      <action.icon className="size-4" />
    </Button>
  ));
};

/**
 * One rule, folded to a line that says what it takes and where it goes. A rule with no place yet
 * starts open, and one that breaks a rule opens to show where. A member who may only read sees
 * every rule open: the read-only form disables the fold too.
 */
const RuleCard = ({ index, count, ...moves }: Moves & { index: number; count: number }) => {
  const { t } = useTranslation('sales');
  const { control } = useFormContext<PlacesDraft>();
  const rule = useWatch({ control, name: `places.${index}` });
  const { errors } = useFormState({ control, name: `places.${index}` });
  const failing = Boolean(errors.places?.[index]);
  const { what, where } = useRuleSummary()(rule);
  const me = useMe();
  const readOnly = !me.loading && !me.can('pipeline.manage');
  const [open, setOpen] = useState(!rule.branchId && !rule.departmentId);
  const title = t('place-rule-n', 'Rule {{n}}', { n: index + 1 });

  // A rule Save refused stays open while it is fixed.
  if (failing && !open) setOpen(true);

  return (
    <div className="rounded-md border">
      <Collapsible open={open || readOnly} onOpenChange={setOpen}>
        <div className="flex items-center gap-1 p-1.5">
          <Collapsible.Trigger
            render={
              <Button type="button" variant="ghost" className="min-w-0 flex-1 justify-start" />
            }
          >
            <Collapsible.TriggerIcon />
            <span className="shrink-0 font-medium">{title}</span>
            <span className="truncate text-muted-foreground">
              {what} → {where}
            </span>
            {failing && (
              <span className="ml-auto shrink-0 text-xs text-destructive-text">
                {t('tab-failing', 'Needs a fix')}
              </span>
            )}
          </Collapsible.Trigger>
          <RuleActions index={index} count={count} title={title} {...moves} />
        </div>
        <Collapsible.Panel keepMounted>
          <div className="flex flex-col gap-4 border-t p-4">
            <RulePlace index={index} />
            <SettingField control={control} name={`places.${index}.scope`}>
              {(field) => (
                <ScopeFields
                  value={field.value}
                  onChange={(patch) => field.onChange({ ...field.value, ...patch })}
                />
              )}
            </SettingField>
            <RuleLimits index={index} />
          </div>
        </Collapsible.Panel>
      </Collapsible>
    </div>
  );
};

/** The stage's place rules, top to bottom; the last rule a line matches decides where it goes. */
export const PlaceRules = () => {
  const { t } = useTranslation('sales');
  const { control, getValues } = useFormContext<PlacesDraft>();
  const rules = useFieldArray({ control, name: 'places' });

  return (
    <SettingsSection
      title={t('place-rules', 'Places')}
      description={t(
        'place-rules-hint',
        'Each line goes to the branch and department of the last rule it matches, so a rule below wins over the ones above it. A line no rule matches keeps its own.',
      )}
      action={
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => rules.append(blankPlace())}
        >
          <IconPlus className="size-4" />
          {t('add-place-rule', 'Add rule')}
        </Button>
      }
    >
      {rules.fields.length === 0 && (
        <p className="text-sm text-muted-foreground">
          {t('no-place-rules', 'No rules yet: lines keep the branch and department they have.')}
        </p>
      )}
      {rules.fields.map((rule, index) => (
        <RuleCard
          key={rule.id}
          index={index}
          count={rules.fields.length}
          onMove={(to) => rules.move(index, to)}
          onCopy={() => rules.insert(index + 1, structuredClone(getValues(`places.${index}`)))}
          onRemove={() => rules.remove(index)}
        />
      ))}
    </SettingsSection>
  );
};
