import { useTranslation } from 'react-i18next';
import type { PickerOption } from '~/components/Picker.tsx';
import { StageDot } from '~/components/StageDot.tsx';
import { useMe } from '~/lib/me.ts';
import type { PipelineStage } from '~/lib/types.ts';

/** What a stage says about moving deals: who may move them in, and who may move them on. */
type Gate = Pick<PipelineStage, 'id' | 'name' | 'canMoveMemberIds' | 'exitRule' | 'exitMemberIds'>;

/**
 * Why the member may not move a deal from `from` to `to`, or null when they may. These are the
 * API's own checks (leaving `from`, then entering `to`), so the board and the deal offer only
 * the moves it takes; it checks again. Staying in the stage is no move, and pipeline managers
 * may make any.
 */
export const useMoveLock = () => {
  const { t } = useTranslation('sales');
  const me = useMe();
  const manages = me.can('pipeline.manage');
  const userId = me.userId ?? '';

  return (from: Gate | undefined, to: Gate) => {
    if (!from || from.id === to.id || manages) return null;

    if (from.exitRule === 'nobody') {
      return t('exit-nobody', 'Only pipeline managers may move deals on from {{name}}', {
        name: from.name,
      });
    }

    if (from.exitRule === 'members' && !from.exitMemberIds.includes(userId)) {
      return t('exit-members', 'Only some members may move deals on from {{name}}', {
        name: from.name,
      });
    }

    if (to.canMoveMemberIds.length && !to.canMoveMemberIds.includes(userId)) {
      return t('move-in-members', 'Only some members may move deals into {{name}}', {
        name: to.name,
      });
    }

    return null;
  };
};

/** The stages as options for a deal in `stageId`: each with its dot, locked where it may not go. */
export const useStageOptions = (
  stageId: string,
  stages: (Gate & { color: string })[],
): PickerOption[] => {
  const lockOf = useMoveLock();
  const from = stages.find((stage) => stage.id === stageId);

  return stages.map((stage) => ({
    value: stage.id,
    label: stage.name,
    icon: <StageDot color={stage.color} className="size-2" />,
    locked: lockOf(from, stage) ?? undefined,
  }));
};
