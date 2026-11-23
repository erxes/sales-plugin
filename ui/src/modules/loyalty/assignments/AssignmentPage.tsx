import { IconAward } from '@tabler/icons-react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { PageContainer, PageHeader, ScrollArea } from 'erxes-ui';
import type { ReactNode } from 'react';
import { useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { useNavigate, useParams } from 'react-router-dom';
import { PageBreadcrumb } from '~/components/PageBreadcrumb.tsx';
import { SettingsForm } from '~/components/SettingsPage.tsx';
import { ErrorState, Loading } from '~/components/States.tsx';
import { paths } from '~/layout/paths.ts';
import { checkWith } from '~/lib/formCheck.ts';
import { useMe } from '~/lib/me.ts';
import { useMutationHandlers } from '~/lib/mutations.ts';
import { client, orpc } from '~/orpc.ts';
import { type AssignmentDraft, assignmentDraftOf, useAssignmentSchema } from './assignmentDraft.ts';
import { GeneralSection, RewardSection, ScheduleSection } from './AssignmentSections.tsx';
import { AudienceSection } from './AudienceSection.tsx';
import { AwardsSection } from './AwardsSection.tsx';
import type { Assignment } from './labels.ts';
import { RunsSection, useRuns, WATCH_MS } from './RunsSection.tsx';
import { StatusSection } from './StatusSection.tsx';

/** Sales › Loyalty › Assignments › the assignment, then its cards in one column. */
const Layout = ({ title, children }: { title: string; children: ReactNode }) => {
  const { t } = useTranslation('sales');

  return (
    <PageContainer>
      <PageHeader>
        <PageHeader.Start variant="flush">
          <PageBreadcrumb
            items={[
              { label: t('loyalty', 'Loyalty'), icon: IconAward },
              { label: t('loyalty-assignments', 'Assignments'), to: paths.loyaltyAssignments },
              { label: title },
            ]}
          />
        </PageHeader.Start>
      </PageHeader>
      <ScrollArea className="min-h-0 flex-1">
        <div className="mx-auto flex w-full max-w-3xl flex-col gap-4 p-6">{children}</div>
      </ScrollArea>
    </PageContainer>
  );
};

/**
 * The form. A new assignment saves as a draft and opens its page; once it has reached owners,
 * its owner type and reward stay.
 */
const AssignmentForm = ({
  assignment,
  canChange,
}: {
  assignment?: Assignment;
  canChange: boolean;
}) => {
  const navigate = useNavigate();
  const locked = Boolean(assignment && assignment.awarded + assignment.skipped + assignment.failed);

  const form = useForm<AssignmentDraft>({
    defaultValues: assignmentDraftOf(assignment),
    resolver: checkWith(useAssignmentSchema()),
  });

  const save = useMutation({
    ...useMutationHandlers([orpc.loyaltyAssignments.key()]),
    mutationFn: (draft: AssignmentDraft) =>
      assignment
        ? client.loyaltyAssignments.update({ id: assignment.id, ...draft })
        : client.loyaltyAssignments.create(draft),
  });

  return (
    <SettingsForm
      form={form}
      canChange={canChange}
      isNew={!assignment}
      saving={save.isPending}
      onSave={(draft) =>
        save.mutate(draft, {
          onSuccess: (saved) => {
            if (!assignment) void navigate(paths.loyaltyAssignment(saved.id));
          },
        })
      }
    >
      <GeneralSection />
      <AudienceSection locked={locked} />
      <RewardSection locked={locked} />
      <ScheduleSection />
    </SettingsForm>
  );
};

/** A saved assignment: where it stands, its form, its runs and whom it reached. */
const Saved = ({ id }: { id: string }) => {
  const { t } = useTranslation('sales');
  const canManage = useMe().can('loyalty_assignment.manage');
  const running = useRuns(id).data?.pages[0]?.items[0]?.status === 'running';

  const assignment = useQuery({
    ...orpc.loyaltyAssignments.get.queryOptions({ input: { id } }),
    retry: false,
    refetchInterval: running ? WATCH_MS : false,
  });

  return (
    <Layout title={assignment.data?.title ?? t('assignment', 'Assignment')}>
      {assignment.isPending && <Loading />}
      {assignment.error && (
        <ErrorState error={assignment.error} retry={() => void assignment.refetch()} />
      )}
      {assignment.data && (
        <>
          <StatusSection assignment={assignment.data} running={running} />
          <AssignmentForm
            key={assignment.data.updatedAt.toString()}
            assignment={assignment.data}
            canChange={canManage && assignment.data.status !== 'archived'}
          />
          <RunsSection assignmentId={id} />
          <AwardsSection assignment={assignment.data} running={running} />
        </>
      )}
    </Layout>
  );
};

/** `/sales/loyalty/assignments/:id` (`new` for a blank one): a loyalty assignment. */
export const AssignmentPage = () => {
  const { t } = useTranslation('sales');
  const { id = 'new' } = useParams();
  const canManage = useMe().can('loyalty_assignment.manage');

  if (id !== 'new') return <Saved key={id} id={id} />;

  return (
    <Layout title={t('new-assignment', 'New assignment')}>
      <AssignmentForm canChange={canManage} />
    </Layout>
  );
};
