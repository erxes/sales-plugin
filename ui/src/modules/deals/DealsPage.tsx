import { IconLayoutKanban, IconPlus } from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import {
  Button,
  buttonVariants,
  PageContainer,
  PageHeader,
  useListDisplay,
  useListFilterParams,
  useOpenRecord,
  ViewBar,
} from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { Link, Navigate, useLocation, useParams } from 'react-router-dom';
import { PageBreadcrumb } from '~/components/PageBreadcrumb.tsx';
import { EmptyState, ErrorState, Loading } from '~/components/States.tsx';
import { paths } from '~/layout/paths.ts';
import { useMe } from '~/lib/me.ts';
import type { DealListInput, PipelineDetail } from '~/lib/types.ts';
import { orpc } from '~/orpc.ts';
import { DealsBoard } from './DealsBoard.tsx';
import { DEALS_DISPLAY, DealsFilter, useDealDisplays } from './DealsFilter.tsx';
import { DealsList } from './DealsList.tsx';
import { DealsTimeline } from './DealsTimeline.tsx';
import { ExportDealsButton, ImportDealsButton } from './DealsTransfer.tsx';
import { DEAL_TYPE } from './record/dealRecord.ts';

/** Sales › board › pipeline, as core's breadcrumbs read. */
const DealsHeader = ({
  pipeline,
  filters,
  onAdd,
}: {
  pipeline: PipelineDetail;
  filters: DealListInput;
  onAdd?: () => void;
}) => {
  const { t } = useTranslation('sales');
  const boards = useQuery(orpc.boards.list.queryOptions({ input: {} }));

  const board = boards.data?.find((each) =>
    each.pipelines.some((candidate) => candidate.id === pipeline.id),
  );

  return (
    <PageHeader>
      <PageHeader.Start variant="flush">
        <PageBreadcrumb
          items={[
            ...(board
              ? [
                  {
                    label: board.name,
                    icon: IconLayoutKanban,
                    to: paths.pipeline(board.pipelines[0]?.id ?? pipeline.id),
                  },
                ]
              : []),
            { label: pipeline.name, to: paths.pipeline(pipeline.id) },
          ]}
        />
      </PageHeader.Start>
      {/* Import and Export beside the one primary action, as core's contacts have them. */}
      <PageHeader.End>
        <ImportDealsButton pipeline={pipeline} />
        <ExportDealsButton pipeline={pipeline} filters={filters} />
        {onAdd && (
          <Button onClick={onAdd}>
            <IconPlus />
            {t('add-deal', 'Add deal')}
          </Button>
        )}
      </PageHeader.End>
    </PageHeader>
  );
};

const PipelineDeals = ({ pipelineId }: { pipelineId: string }) => {
  const { t } = useTranslation('sales');
  const me = useMe();
  const { open, openNew } = useOpenRecord();
  const params = useListFilterParams();
  const [display] = useListDisplay(DEALS_DISPLAY, useDealDisplays());
  const pipeline = useQuery(orpc.pipelines.get.queryOptions({ input: { id: pipelineId } }));

  if (pipeline.error) {
    return <ErrorState error={pipeline.error} retry={() => void pipeline.refetch()} />;
  }

  if (pipeline.isPending) return <Loading />;

  const { stages, labels } = pipeline.data;
  const firstStage = stages.find((stage) => !stage.archivedAt)?.id;
  const canAdd = me.can('deal.manage') && Boolean(firstStage);
  const filters = params;
  const openDeal = (id: string) => open({ contentType: DEAL_TYPE, contentId: id });
  const addIn = (stageId: string) => openNew(DEAL_TYPE, { pipelineId, stageId });
  const addFirst = canAdd && firstStage ? () => addIn(firstStage) : undefined;

  return (
    <PageContainer>
      <DealsHeader pipeline={pipeline.data} filters={filters} onAdd={addFirst} />
      <ViewBar recordType={DEAL_TYPE} allLabel={t('all-deals', 'All deals')}>
        <DealsFilter pipeline={pipeline.data} filters={filters} />
      </ViewBar>
      {display === 'table' ? (
        <DealsList
          pipelineId={pipelineId}
          stages={stages}
          filters={filters}
          filtered={Boolean(params.filter || params.search)}
          onOpen={openDeal}
          empty={
            <EmptyState
              icon={<IconLayoutKanban />}
              title={t('no-deals-yet', 'No deals yet')}
              description={t('no-deals-hint', 'Deals move through this pipeline’s stages.')}
              action={
                addFirst && (
                  <Button onClick={addFirst}>
                    <IconPlus />
                    {t('add-deal', 'Add deal')}
                  </Button>
                )
              }
            />
          }
        />
      ) : display === 'timeline' ? (
        <DealsTimeline pipelineId={pipelineId} filters={filters} onOpen={openDeal} />
      ) : (
        <DealsBoard
          pipelineId={pipelineId}
          labels={labels}
          filters={filters}
          onOpen={openDeal}
          onAdd={canAdd ? addIn : undefined}
        />
      )}
    </PageContainer>
  );
};

/** `/sales/deals/:pipelineId`; without one, the first pipeline the member can see. */
export const DealsPage = () => {
  const { t } = useTranslation('sales');
  const { pipelineId } = useParams();
  const me = useMe();
  const boards = useQuery(orpc.boards.list.queryOptions({ input: {} }));
  // A link with a view or filter keeps it on the way to the pipeline.
  const { search } = useLocation();

  if (pipelineId) return <PipelineDeals key={pipelineId} pipelineId={pipelineId} />;

  if (boards.error) return <ErrorState error={boards.error} retry={() => void boards.refetch()} />;

  if (boards.isPending) return <Loading />;

  const first = boards.data.flatMap((board) => board.pipelines)[0];

  if (first) return <Navigate to={{ pathname: paths.pipeline(first.id), search }} replace />;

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
