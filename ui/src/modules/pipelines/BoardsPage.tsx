import {
  IconArchive,
  IconChevronRight,
  IconDots,
  IconLayoutKanban,
  IconPencil,
  IconPlus,
  IconTrash,
} from '@tabler/icons-react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Button, DropdownMenu, PageContainer, useConfirm } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate } from 'react-router-dom';
import { NameSheet } from '~/components/NameSheet.tsx';
import { SettingsHeader } from '~/components/SettingsTable.tsx';
import { EmptyState, ErrorState, Loading } from '~/components/States.tsx';
import { paths } from '~/layout/paths.ts';
import { useMe } from '~/lib/me.ts';
import { useMutationHandlers } from '~/lib/mutations.ts';
import { usePanel } from '~/lib/panel.ts';
import type { Board } from '~/lib/types.ts';
import { orpc } from '~/orpc.ts';

type Editing = { kind: 'board'; board?: Board } | { kind: 'pipeline'; boardId: string };

const BoardMenu = ({ board, onRename }: { board: Board; onRename: () => void }) => {
  const { t } = useTranslation('sales');
  const { confirm } = useConfirm();
  const handlers = useMutationHandlers([orpc.boards.key()]);
  const archive = useMutation(orpc.boards.archive.mutationOptions(handlers));
  const remove = useMutation(orpc.boards.remove.mutationOptions(handlers));

  return (
    <DropdownMenu>
      <DropdownMenu.Trigger
        render={
          <Button
            variant="ghost"
            size="icon"
            aria-label={t('board-actions', '{{name}} actions', { name: board.name })}
          />
        }
      >
        <IconDots className="size-4" />
      </DropdownMenu.Trigger>
      <DropdownMenu.Content align="end">
        <DropdownMenu.Item onClick={onRename}>
          <IconPencil />
          {t('rename', 'Rename')}
        </DropdownMenu.Item>
        <DropdownMenu.Item onClick={() => archive.mutate({ id: board.id })}>
          <IconArchive />
          {t('archive', 'Archive')}
        </DropdownMenu.Item>
        <DropdownMenu.Item
          variant="destructive"
          onClick={() =>
            void confirm({
              message: t('remove-board-confirm', 'Delete {{name}} and its pipelines?', {
                name: board.name,
              }),
            }).then(() => remove.mutate({ id: board.id }))
          }
        >
          <IconTrash />
          {t('delete', 'Delete')}
        </DropdownMenu.Item>
      </DropdownMenu.Content>
    </DropdownMenu>
  );
};

const BoardSection = ({ board, onEdit }: { board: Board; onEdit: (editing: Editing) => void }) => {
  const { t } = useTranslation('sales');
  const me = useMe();

  return (
    <section className="flex flex-col rounded-xl border" aria-label={board.name}>
      <header className="flex items-center gap-2 border-b px-4 py-2">
        <IconLayoutKanban className="size-4 text-muted-foreground" />
        <h2 className="flex-1 text-sm font-semibold">{board.name}</h2>
        {me.can('pipeline.manage') && (
          <Button
            variant="ghost"
            size="sm"
            onClick={() => onEdit({ kind: 'pipeline', boardId: board.id })}
          >
            <IconPlus className="size-4" />
            {t('add-pipeline', 'Add pipeline')}
          </Button>
        )}
        {me.can('board.manage') && (
          <BoardMenu board={board} onRename={() => onEdit({ kind: 'board', board })} />
        )}
      </header>
      {board.pipelines.length === 0 && (
        <p className="px-4 py-3 text-sm text-muted-foreground">
          {t('no-pipelines-on-board', 'No pipelines on this board yet.')}
        </p>
      )}
      {board.pipelines.map((pipeline) => (
        <Link
          key={pipeline.id}
          to={paths.settingsPipeline(pipeline.id)}
          className="flex items-center gap-2 px-4 py-2.5 text-sm hover:bg-muted/50"
        >
          <span className="flex-1">{pipeline.name}</span>
          <IconChevronRight className="size-4 text-muted-foreground" />
        </Link>
      ))}
    </section>
  );
};

/** The open side panel: `?board=new|<id>` for a board, `?pipelineIn=<boardId>` for a new pipeline. */
const useBoardPanels = () => {
  const board = usePanel('board');
  const pipeline = usePanel('pipelineIn');

  return {
    board,
    pipeline,
    edit: (editing: Editing) =>
      editing.kind === 'pipeline'
        ? pipeline.open(editing.boardId)
        : board.open(editing.board?.id ?? 'new'),
    close: () => {
      board.close();
      pipeline.close();
    },
  };
};

/** Boards with their pipelines: add, rename and remove boards; add a pipeline to edit. */
export const BoardsPage = () => {
  const { t } = useTranslation('sales');
  const me = useMe();
  const navigate = useNavigate();
  const boards = useQuery(orpc.boards.list.queryOptions({ input: {} }));
  const panels = useBoardPanels();
  const handlers = useMutationHandlers([orpc.boards.key()], panels.close);
  const createBoard = useMutation(orpc.boards.create.mutationOptions(handlers));
  const renameBoard = useMutation(orpc.boards.update.mutationOptions(handlers));
  const createPipeline = useMutation(orpc.pipelines.create.mutationOptions(handlers));
  const renaming = boards.data?.find((board) => board.id === panels.board.openId);

  const addPipeline = (boardId: string, name: string) =>
    createPipeline.mutate(
      {
        boardId,
        name,
        stages: [
          { name: t('stage-new', 'New') },
          { name: t('stage-won', 'Won'), probability: 'won' },
        ],
      },
      { onSuccess: (pipeline) => void navigate(paths.settingsPipeline(pipeline.id)) },
    );

  return (
    <PageContainer>
      <SettingsHeader
        title={t('boards-pipelines', 'Boards and pipelines')}
        icon={IconLayoutKanban}
        addLabel={t('add-board', 'Add board')}
        onAdd={me.can('board.manage') ? () => panels.board.open('new') : undefined}
      />
      {/* Boards group pipelines, so each is a section with its pipelines; a flat table would lose empty boards. */}
      <div className="styled-scroll flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-3">
        {boards.isPending && <Loading />}
        {boards.error && <ErrorState error={boards.error} retry={() => void boards.refetch()} />}
        {boards.data?.length === 0 && (
          <EmptyState
            icon={<IconLayoutKanban />}
            title={t('no-boards', 'No boards yet')}
            description={t('no-boards-hint', 'A board groups pipelines, such as one per team.')}
          />
        )}
        {boards.data?.map((board) => (
          <BoardSection key={board.id} board={board} onEdit={panels.edit} />
        ))}
      </div>
      {panels.board.isNew && (
        <NameSheet
          title={t('new-board', 'New board')}
          saving={createBoard.isPending}
          onSave={(name) => createBoard.mutate({ name })}
          onClose={panels.close}
        />
      )}
      {renaming && (
        <NameSheet
          key={renaming.id}
          title={t('rename-board', 'Rename board')}
          initial={renaming.name}
          saving={renameBoard.isPending}
          onSave={(name) => renameBoard.mutate({ id: renaming.id, name })}
          onClose={panels.close}
        />
      )}
      {panels.pipeline.openId && (
        <NameSheet
          title={t('new-pipeline', 'New pipeline')}
          saving={createPipeline.isPending}
          onSave={(name) => panels.pipeline.openId && addPipeline(panels.pipeline.openId, name)}
          onClose={panels.close}
        />
      )}
    </PageContainer>
  );
};
