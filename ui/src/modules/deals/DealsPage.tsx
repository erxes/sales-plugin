import { IconLayoutKanban } from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import { buttonVariants, PageHeader } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, Navigate, useParams } from 'react-router-dom';
import { EmptyState, ErrorState, Loading } from '~/components/States.tsx';
import { paths } from '~/layout/paths.ts';
import { useMe } from '~/lib/me.ts';
import { orpc } from '~/orpc.ts';
import { AddDealDialog } from './AddDealDialog.tsx';
import { DealSheet } from '@/deals/sheet/DealSheet.tsx';
import { DealsBoard } from './DealsBoard.tsx';
import { DealsList } from './DealsList.tsx';
import { DealsToolbar } from './DealsToolbar.tsx';
import { useDealFilters } from './useDealFilters.ts';

const PipelineDeals = ({ pipelineId }: { pipelineId: string }) => {
  const me = useMe();
  const state = useDealFilters();
  const pipeline = useQuery(orpc.pipelines.get.queryOptions({ input: { id: pipelineId } }));
  const [addTo, setAddTo] = useState<string | null>(null);

  if (pipeline.error) {
    return <ErrorState error={pipeline.error} retry={() => void pipeline.refetch()} />;
  }

  if (pipeline.isPending) return <Loading />;

  const { stages, labels } = pipeline.data;
  const open = (id: string) => state.set('deal', id);
  const canAdd = me.can('deal.manage') && stages.length > 0;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <PageHeader>
        <PageHeader.Start>
          <h1 className="truncate text-sm font-semibold">{pipeline.data.name}</h1>
        </PageHeader.Start>
      </PageHeader>
      <DealsToolbar
        state={state}
        labels={labels}
        onAdd={canAdd ? () => setAddTo(stages[0]?.id ?? null) : undefined}
      />
      {state.view === 'list' ? (
        <DealsList pipelineId={pipelineId} stages={stages} filters={state.filters} onOpen={open} />
      ) : (
        <DealsBoard
          pipelineId={pipelineId}
          labels={labels}
          filters={state.filters}
          onOpen={open}
          onAdd={canAdd ? setAddTo : undefined}
        />
      )}
      {addTo && (
        <AddDealDialog
          stages={stages}
          stageId={addTo}
          onClose={() => setAddTo(null)}
          onCreated={(id) => {
            setAddTo(null);
            open(id);
          }}
        />
      )}
      {state.openDealId && (
        <DealSheet
          key={state.openDealId}
          id={state.openDealId}
          pipeline={pipeline.data}
          onOpen={open}
          onClose={() => state.set('deal', null)}
        />
      )}
    </div>
  );
};

/** `/sales/deals/:pipelineId`; without one, the first pipeline the member can see. */
export const DealsPage = () => {
  const { t } = useTranslation('sales');
  const { pipelineId } = useParams();
  const me = useMe();
  const boards = useQuery(orpc.boards.list.queryOptions({ input: {} }));

  if (pipelineId) return <PipelineDeals key={pipelineId} pipelineId={pipelineId} />;

  if (boards.error) return <ErrorState error={boards.error} retry={() => void boards.refetch()} />;

  if (boards.isPending) return <Loading />;

  const first = boards.data.flatMap((board) => board.pipelines)[0];

  if (first) return <Navigate to={paths.pipeline(first.id)} replace />;

  return (
    <EmptyState
      icon={<IconLayoutKanban />}
      title={t('no-pipelines', 'No pipelines yet')}
      description={t(
        'no-pipelines-hint',
        'A pipeline lists the stages a deal goes through, such as Lead, Offer and Won.',
      )}
      action={
        me.can('board.manage') ? (
          <Link to={paths.settingsBoards} className={buttonVariants()}>
            {t('set-up-pipeline', 'Set up a pipeline')}
          </Link>
        ) : undefined
      }
    />
  );
};
