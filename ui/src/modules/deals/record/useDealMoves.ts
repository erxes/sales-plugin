import { useMe } from '~/lib/me.ts';
import type { DealDetail, PipelineStage } from '~/lib/types.ts';
import { useMoveLock } from '@/deals/stageMoves.tsx';
import { stagesFor, useDeal, useDealPipeline } from './dealRecord.ts';
import { useDealMutations } from './useDealMutations.ts';

export type DealMoves = {
  deal: DealDetail;
  stages: PipelineStage[];
  /** The member may not move deals, or a move is on its way. */
  disabled: boolean;
  /** Why the member may not move the deal to a stage, or null when they may. */
  lockOf: (stage: PipelineStage) => string | null;
  onMove: (stageId: string) => void;
};

/** The deal, its pipeline's stages and moving it between them; `moves` once both have loaded. */
export const useDealMoves = (
  dealId: string,
): { moves: DealMoves | null; failed: boolean; canMove: boolean } => {
  const me = useMe();
  const deal = useDeal(dealId);
  const pipeline = useDealPipeline(deal.data);
  const { move } = useDealMutations();
  const lockOf = useMoveLock();
  const canMove = me.can('deal.manage');
  const failed = Boolean(deal.error ?? pipeline.error);

  if (failed || !deal.data || !pipeline.data) return { moves: null, failed, canMove };

  // A move shows at once; the deal refetches before the mutation settles.
  const shown = move.isPending ? { ...deal.data, stageId: move.variables.stageId } : deal.data;
  const stages = stagesFor(pipeline.data, deal.data);
  const from = stages.find((stage) => stage.id === shown.stageId);

  return {
    moves: {
      deal: shown,
      stages,
      disabled: !canMove || move.isPending,
      lockOf: (stage) => lockOf(from, stage),
      onMove: (stageId) => {
        if (stageId !== shown.stageId) move.mutate({ id: shown.id, stageId });
      },
    },
    failed,
    canMove,
  };
};
