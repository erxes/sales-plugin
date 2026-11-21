import { IconEye, IconLock, IconLockOpen, IconLogin2 } from '@tabler/icons-react';
import { Badge, Button } from 'erxes-ui';
import { useFormContext, useWatch } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { MembersPicker } from '~/components/pickers.tsx';
import { ChoiceSetting, SettingField, SettingRows } from '~/components/SettingsFields.tsx';
import { TeamsPicker } from '~/components/teamPickers.tsx';
import type { PipelineDraft } from './pipelineDraft.ts';

// A stage's rules, folded under its row: who sees it, who may move deals into it and on from
// it. Folded, the row says in a few words what differs from the defaults.

/** A new stage has no rules yet: the API makes it `anyone`. */
const ANYONE = 'anyone';

const useStageRules = (index: number) => {
  const { control } = useFormContext<PipelineDraft>();

  const [name, probability, departmentIds, moveIn, exitRule, exitMemberIds] = useWatch({
    control,
    name: [
      `stages.${index}.name`,
      `stages.${index}.probability`,
      `stages.${index}.departmentIds`,
      `stages.${index}.canMoveMemberIds`,
      `stages.${index}.exitRule`,
      `stages.${index}.exitMemberIds`,
    ],
  });

  return {
    name: name ?? '',
    closed: probability === 'won' || probability === 'lost' ? probability : null,
    seenBy: departmentIds?.length ?? 0,
    movedInBy: moveIn?.length ?? 0,
    exitRule: exitRule ?? ANYONE,
    movedOnBy: exitMemberIds?.length ?? 0,
  };
};

/** Whether the stage has rules besides the defaults, for its rules button. */
export const useHasRules = (index: number) => {
  const rules = useStageRules(index);

  return rules.seenBy > 0 || rules.movedInBy > 0 || rules.exitRule !== ANYONE;
};

/**
 * Under a folded stage: who sees it and who moves its deals, when not everyone; on a won or
 * lost stage anyone may reopen, a nudge to keep its deals closed.
 */
export const StageSummary = ({ index }: { index: number }) => {
  const { t } = useTranslation('sales');
  const { setValue } = useFormContext<PipelineDraft>();
  const rules = useStageRules(index);
  const reopenable = rules.closed && rules.exitRule === ANYONE;

  const chips = [
    rules.seenBy > 0 && (
      <Badge key="seen" variant="secondary">
        <IconEye className="size-3.5" />
        {t('stage-seen-by', 'Seen by {{count}} departments', {
          count: rules.seenBy,
          defaultValue_one: 'Seen by {{count}} department',
        })}
      </Badge>
    ),
    rules.movedInBy > 0 && (
      <Badge key="in" variant="secondary">
        <IconLogin2 className="size-3.5" />
        {t('stage-moved-in-by', '{{count}} members move deals here', {
          count: rules.movedInBy,
          defaultValue_one: '{{count}} member moves deals here',
        })}
      </Badge>
    ),
    rules.exitRule !== ANYONE && (
      <Badge key="out" variant="secondary">
        <IconLock className="size-3.5" />
        {rules.exitRule === 'nobody'
          ? t('stage-moved-on-by-managers', 'Only pipeline managers move deals on')
          : t('stage-moved-on-by', '{{count}} members move deals on', {
              count: rules.movedOnBy,
              defaultValue_one: '{{count}} member moves deals on',
            })}
      </Badge>
    ),
  ].filter(Boolean);

  if (!chips.length && !reopenable) return null;

  return (
    <div className="flex flex-wrap items-center gap-1.5 pb-2 pl-10 pr-3">
      {chips}
      {reopenable && (
        <>
          <Badge variant="warning">
            <IconLockOpen className="size-3.5" />
            {rules.closed === 'won'
              ? t('won-reopenable', 'Anyone can reopen its won deals')
              : t('lost-reopenable', 'Anyone can reopen its lost deals')}
          </Badge>
          <Button
            type="button"
            variant="ghost"
            size="xs"
            onClick={() => setValue(`stages.${index}.exitRule`, 'nobody', { shouldDirty: true })}
          >
            {t('keep-closed', 'Keep them closed')}
          </Button>
        </>
      )}
    </div>
  );
};

/** Who sees the stage: with no department picked, everyone who sees the pipeline. */
const SeenByField = ({ index, name }: { index: number; name: string }) => {
  const { t } = useTranslation('sales');
  const { control, setValue } = useFormContext<PipelineDraft>();
  const memberIds = useWatch({ control, name: `stages.${index}.memberIds` });

  return (
    <SettingField
      control={control}
      name={`stages.${index}.departmentIds`}
      label={t('seen-by', 'Seen by')}
      description={t('seen-by-hint', 'With none picked, everyone who sees the pipeline sees it.')}
      row
    >
      {(field) => (
        <TeamsPicker
          kind="department"
          variant="outline"
          className="w-full"
          label={t('stage-departments', 'Departments that see {{name}}', { name })}
          empty={t('everyone', 'Everyone')}
          value={field.value ?? []}
          onChange={(departmentIds) => {
            field.onChange(departmentIds);
            setValue(
              `stages.${index}.visibility`,
              departmentIds.length || memberIds?.length ? 'private' : 'public',
              { shouldDirty: true },
            );
          }}
        />
      )}
    </SettingField>
  );
};

/** The stage's rules, opened under its row. Pipeline managers always may move deals. */
export const StageRules = ({ index }: { index: number }) => {
  const { t } = useTranslation('sales');
  const { control } = useFormContext<PipelineDraft>();
  const { name, exitRule, movedOnBy } = useStageRules(index);

  return (
    <div className="mb-3 ml-10 mr-3 rounded-md border bg-muted/30 px-4 py-3">
      <SettingRows>
        <SeenByField index={index} name={name} />
        <SettingField
          control={control}
          name={`stages.${index}.canMoveMemberIds`}
          label={t('move-in-who', 'Who can move deals here')}
          description={t('move-in-hint', 'With nobody picked, anyone who may change deals can.')}
          row
        >
          {(field) => (
            <MembersPicker
              variant="outline"
              className="w-full"
              label={t('move-in-who-of', 'Who can move deals into {{name}}', { name })}
              empty={t('rule-anyone', 'Anyone')}
              value={field.value ?? []}
              onChange={field.onChange}
            />
          )}
        </SettingField>
        <ChoiceSetting
          control={control}
          name={`stages.${index}.exitRule`}
          label={t('move-on-who', 'Who can move deals on from here')}
          description={t('managers-always-can', 'Pipeline managers always can.')}
          choices={{
            anyone: t('rule-anyone', 'Anyone'),
            members: t('rule-members', 'Only these members'),
            nobody: t('rule-nobody', 'Nobody'),
          }}
          row
        />
        {exitRule === 'members' && (
          <SettingField
            control={control}
            name={`stages.${index}.exitMemberIds`}
            label={t('move-on-members', 'Members who can move deals on')}
            description={
              movedOnBy
                ? undefined
                : t('move-on-members-empty', 'With nobody picked, only pipeline managers can.')
            }
            row
          >
            {(field) => (
              <MembersPicker
                variant="outline"
                className="w-full"
                label={t('move-on-members-of', 'Who can move deals on from {{name}}', { name })}
                empty={t('pick-members', 'Pick members')}
                value={field.value ?? []}
                onChange={field.onChange}
              />
            )}
          </SettingField>
        )}
      </SettingRows>
    </div>
  );
};
