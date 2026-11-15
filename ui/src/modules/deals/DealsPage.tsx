import { IconLayoutKanban, IconPlus } from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import { Button, buttonVariants, PageContainer, PageHeader } from 'erxes-ui';
import { parseAsString, useQueryStates } from 'nuqs';
import { useTranslation } from 'react-i18next';
import { Link, Navigate, useLocation, useParams } from 'react-router-dom';
import { PageBreadcrumb } from '~/components/PageBreadcrumb.tsx';
import { EmptyState, ErrorState, Loading } from '~/components/States.tsx';
import { paths } from '~/layout/paths.ts';
import { useMe } from '~/lib/me.ts';
import type { PipelineDetail } from '~/lib/types.ts';
import { orpc } from '~/orpc.ts';
import { DealSheet } from '@/deals/sheet/DealSheet.tsx';
import { DealsBoard } from './DealsBoard.tsx';
import { DealsFilter, useDealView } from './DealsFilter.tsx';
import { DealsList } from './DealsList.tsx';
import { NewDealSheet } from './NewDealSheet.tsx';
import { useDealFilters } from './useDealFilters.ts';

/**
 * `?deal=<id>` opens a deal in the side panel; `?deal=new&stage=<id>` a new one in that stage,
 * and `&customer=<id>` or `&company=<id>` (from a contact's panel in core) a new one for them.
 */
const useDealPanel = () => {
  const [{ deal, stage, customer, company }, setPanel] = useQueryStates(
    { deal: parseAsString, stage: parseAsString, customer: parseAsString, company: parseAsString },
    { history: 'push' },
  );

  const cleared = { stage: null, customer: null, company: null };

  return {
    openId: deal,
    stageId: stage,
    contact: { customerId: customer, companyId: company },
    open: (id: string) => void setPanel({ ...cleared, deal: id }),
    add: (stageId: string) => void setPanel({ ...cleared, deal: 'new', stage: stageId }),
    close: () => void setPanel({ ...cleared, deal: null }),
  };
};

/** Sales › board › pipeline, as core's breadcrumbs read. */
const DealsHeader = ({ pipeline, onAdd }: { pipeline: PipelineDetail; onAdd?: () => void }) => {
  const { t } = useTranslation('sales');
  const boards = useQuery(orpc.boards.list.queryOptions({ input: {} }));

  const board = boards.data?.find((each) =>
    each.pipelines.some((candidate) => candidate.id === pipeline.id),
  );

  return (
    <PageHeader>
      <PageHeader.Start>
        <PageBreadcrumb
          items={[
            ...(board ? [{ label: board.name, icon: IconLayoutKanban }] : []),
            { label: pipeline.name },
          ]}
        />
      </PageHeader.Start>
      {onAdd && (
        <PageHeader.End>
          <Button onClick={onAdd}>
            <IconPlus />
            {t('add-deal', 'Add deal')}
          </Button>
        </PageHeader.End>
      )}
    </PageHeader>
  );
};

const PipelineDeals = ({ pipelineId }: { pipelineId: string }) => {
  const { t } = useTranslation('sales');
  const me = useMe();
  const { filters, filtered } = useDealFilters();
  const { view } = useDealView();
  const panel = useDealPanel();
  const pipeline = useQuery(orpc.pipelines.get.queryOptions({ input: { id: pipelineId } }));

  if (pipeline.error) {
    return <ErrorState error={pipeline.error} retry={() => void pipeline.refetch()} />;
  }

  if (pipeline.isPending) return <Loading />;

  const { stages, labels } = pipeline.data;
  const firstStage = stages.find((stage) => !stage.archivedAt)?.id;
  const canAdd = me.can('deal.manage') && Boolean(firstStage);
  const addFirst = canAdd && firstStage ? () => panel.add(firstStage) : undefined;

  return (
    <PageContainer>
      <DealsHeader pipeline={pipeline.data} onAdd={addFirst} />
      <DealsFilter labels={labels} />
      {view === 'list' ? (
        <DealsList
          pipelineId={pipelineId}
          stages={stages}
          filters={filters}
          filtered={filtered}
          onOpen={panel.open}
          empty={
            <EmptyState
              icon={<IconLayoutKanban />}
              title={t('no-deals', 'No deals yet')}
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
      ) : (
        <DealsBoard
          pipelineId={pipelineId}
          labels={labels}
          filters={filters}
          onOpen={panel.open}
          onAdd={canAdd ? panel.add : undefined}
        />
      )}
      {panel.openId === 'new' && canAdd && (
        <NewDealSheet
          stages={stages}
          stageId={panel.stageId ?? firstStage ?? ''}
          contact={panel.contact}
          onClose={panel.close}
          onCreated={panel.open}
        />
      )}
      {panel.openId && panel.openId !== 'new' && (
        <DealSheet
          key={panel.openId}
          id={panel.openId}
          pipeline={pipeline.data}
          onOpen={panel.open}
          onClose={panel.close}
        />
      )}
    </PageContainer>
  );
};

/** `/sales/deals/:pipelineId`; without one, the first pipeline the member can see. */
export const DealsPage = () => {
  const { t } = useTranslation('sales');
  const { pipelineId } = useParams();
  const { search } = useLocation();
  const me = useMe();
  const boards = useQuery(orpc.boards.list.queryOptions({ input: {} }));

  if (pipelineId) return <PipelineDeals key={pipelineId} pipelineId={pipelineId} />;

  if (boards.error) return <ErrorState error={boards.error} retry={() => void boards.refetch()} />;

  if (boards.isPending) return <Loading />;

  const first = boards.data.flatMap((board) => board.pipelines)[0];

  // The query goes along: `?deal=new&customer=…` opens the new deal there.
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
