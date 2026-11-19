import { sql } from 'drizzle-orm';
import { boards, labels, pipelines, stages } from '../../api/src/db/schema/pipelines.ts';
import { teamMembers, teams } from '../../api/src/db/schema/teams.ts';
import { IMPORTER, Text } from '../../api/src/legacy/officenext/common.ts';
import {
  CARD_BOARDS,
  CARD_TYPES,
  type CardType,
  convertBoard,
  convertLabel,
  convertPipeline,
  convertStage,
  labelKey,
  NO_STAGE,
} from '../../api/src/legacy/officenext/pipelines.ts';
import { convertTeam, membersOfUnit, teamsOfUser } from '../../api/src/legacy/officenext/teams.ts';
import { type Doc, documents, idOf, idsIn, readAll, type Run } from './run.ts';
import { type Pending, writeRows } from './writer.ts';

/** Teams, boards, pipelines, stages and labels: everything deals hang on. */

const cardType = (document: Doc, fallback: CardType | null): CardType | null => {
  const type = Text.parse(document.type);

  return CARD_TYPES.find((card) => card === type) ?? (type ? null : fallback);
};

/** Who else keeps a type the old shared collections hold. */
const ownerOf = (type: string | null) =>
  type === 'task' ? 'Operation’s' : type === 'ticket' ? 'Frontline’s' : 'not a sales record';

export const importTeams = async (run: Run) => {
  const { report, context } = run;
  const items: Pending<typeof teams.$inferInsert>[] = [];
  const members = new Map<string, Set<string>>();

  for (const [source, kind] of [
    ['erxes.branches', 'branch'],
    ['erxes.departments', 'department'],
  ] as const) {
    for await (const document of documents(run, source)) {
      report.seen(source);

      const converted = convertTeam(document, kind, context);

      if ('skip' in converted) report.skip(source, idOf(document), converted.skip);
      else items.push({ ...converted, source, id: idOf(document), key: converted.row.id ?? '' });

      const listed = membersOfUnit(document);

      for (const userId of listed?.userIds ?? [])
        (members.get(userId) ?? members.set(userId, new Set()).get(userId))?.add(
          listed?.teamId ?? '',
        );
    }
  }

  await writeRows(run.tx, report, teams, teams.id, items);

  const known = await idsIn(run, 'sales_teams');
  const memberRows: Pending<typeof teamMembers.$inferInsert>[] = [];

  for await (const document of documents(run, 'erxes.users')) {
    report.seen('erxes.users');

    const own = teamsOfUser(document);
    const userId = context.mapId('user', idOf(document));

    const teamIds = new Set(
      [...(own?.teamIds ?? []), ...(members.get(idOf(document)) ?? [])].map((id) =>
        context.mapId('unit', id),
      ),
    );

    const kept = [...teamIds].filter((teamId) => known.has(teamId));

    if (kept.length === 0) {
      report.skip(
        'erxes.users',
        idOf(document),
        teamIds.size
          ? 'its branches and departments were not imported'
          : 'in no branch or department',
      );
      continue;
    }

    memberRows.push(
      ...kept.map((teamId) => ({
        row: { orgId: context.orgId, teamId, userId },
        source: 'erxes.users',
        id: `${idOf(document)} in ${teamId}`,
        key: `${teamId}/${userId}`,
      })),
    );
  }

  await writeRows(
    run.tx,
    report,
    teamMembers,
    sql<string>`${teamMembers.teamId} || '/' || ${teamMembers.userId}`,
    memberRows,
  );
};

/** Boards of every card type by id, for the names merged boards give their pipelines. */
const boardNames = async (run: Run) => {
  const names = new Map<string, string>();

  for (const source of [
    'erxes.sales_boards',
    'erxes.boards',
    'erxes.purchases_boards',
    'erxes_office.boards',
  ]) {
    for (const board of await readAll(run, source)) {
      const name = Text.parse(board.name);

      if (name && !names.has(idOf(board))) names.set(idOf(board), name);
    }
  }

  return names;
};

const madeBoard = (
  run: Run,
  board: { id: string; name: string },
): Pending<typeof boards.$inferInsert> => ({
  row: { ...board, orgId: run.context.orgId, createdBy: IMPORTER },
  source: 'importer',
  id: board.id,
  key: board.id,
});

export const importBoards = async (run: Run) => {
  const { report, context } = run;
  const items = Object.values(CARD_BOARDS).map((board) => madeBoard(run, board));
  const taken = new Set(items.map((item) => item.key));

  for (const [source, fallback] of [
    ['erxes.sales_boards', 'deal'],
    ['erxes.boards', null],
    ['erxes.purchases_boards', 'purchase'],
    ['erxes_office.boards', null],
  ] as const) {
    for await (const document of documents(run, source)) {
      report.seen(source);

      const type = cardType(document, fallback);
      const id = idOf(document);

      if (type === null)
        report.skip(
          source,
          id,
          `type ${Text.parse(document.type)}: ${ownerOf(Text.parse(document.type))}`,
        );
      else if (type !== 'deal')
        report.skip(
          source,
          id,
          `merged into the ${CARD_BOARDS[type].name} board; its pipelines carry its name`,
        );
      else if (taken.has(id))
        report.skip(source, id, 'same board already taken from an earlier collection');
      else {
        const converted = convertBoard(document, context);

        if ('skip' in converted) report.skip(source, id, converted.skip);
        else {
          taken.add(id);
          items.push({ ...converted, source, id, key: id });
        }
      }
    }
  }

  await writeRows(run.tx, report, boards, boards.id, items);
};

export const importPipelines = async (run: Run) => {
  const { report, context } = run;
  const names = await boardNames(run);
  const known = await idsIn(run, 'sales_boards');
  const items: Pending<typeof pipelines.$inferInsert>[] = [];
  const taken = new Set<string>();

  for (const [source, fallback] of [
    ['erxes.sales_pipelines', 'deal'],
    ['erxes.pipelines', null],
    ['erxes.purchases_pipelines', 'purchase'],
    ['erxes_office.pipelines', null],
  ] as const) {
    for await (const document of documents(run, source)) {
      report.seen(source);

      const id = idOf(document);
      const type = cardType(document, fallback);
      const boardId = Text.parse(document.boardId);

      if (type === null) {
        report.skip(
          source,
          id,
          `type ${Text.parse(document.type)}: ${ownerOf(Text.parse(document.type))}`,
        );
        continue;
      }

      if (taken.has(id)) {
        report.skip(source, id, 'same pipeline already taken from an earlier collection');
        continue;
      }

      const place =
        type === 'deal'
          ? {
              boardId: boardId && known.has(boardId) ? boardId : CARD_BOARDS.noBoard.id,
              boardName: null,
            }
          : {
              boardId: CARD_BOARDS[type].id,
              boardName: boardId ? (names.get(boardId) ?? null) : null,
            };

      const converted = convertPipeline(document, context, place);

      if ('skip' in converted) report.skip(source, id, converted.skip);
      else {
        taken.add(id);
        items.push({
          ...converted,
          source,
          id,
          key: id,
          notes:
            place.boardId === CARD_BOARDS.noBoard.id
              ? ['no board: placed on Pipelines without a board']
              : [],
        });
      }
    }
  }

  items.push({
    row: {
      id: NO_STAGE.pipelineId,
      orgId: context.orgId,
      boardId: CARD_BOARDS.noStage.id,
      name: CARD_BOARDS.noStage.name,
      createdBy: IMPORTER,
    },
    source: 'importer',
    id: NO_STAGE.pipelineId,
    key: NO_STAGE.pipelineId,
  });

  await writeRows(run.tx, report, pipelines, pipelines.id, items);
};

export const importStages = async (run: Run) => {
  const { report, context } = run;
  const known = await idsIn(run, 'sales_pipelines');
  const items: Pending<typeof stages.$inferInsert>[] = [];
  const taken = new Set<string>();
  const codes = new Set<string>();

  for (const source of [
    'erxes.sales_stages',
    'erxes.stages',
    'erxes.purchases_stages',
    'erxes_office.stages',
  ]) {
    for await (const document of documents(run, source)) {
      report.seen(source);

      const id = idOf(document);
      const converted = convertStage(document, context);

      if ('skip' in converted) report.skip(source, id, converted.skip);
      else if (taken.has(id))
        report.skip(source, id, 'same stage already taken from an earlier collection');
      else if (!known.has(converted.row.pipelineId))
        report.skip(source, id, `pipeline not imported (${ownerOf(Text.parse(document.type))})`);
      else {
        const notes = [];
        const code = `${converted.row.pipelineId}\n${converted.row.code}`;

        if (converted.row.code && codes.has(code)) {
          converted.row.code = null;
          notes.push('code already used in the pipeline: cleared');
        }

        codes.add(code);
        taken.add(id);
        items.push({ ...converted, source, id, key: id, notes });
      }
    }
  }

  items.push({
    row: {
      id: NO_STAGE.stageId,
      orgId: context.orgId,
      pipelineId: NO_STAGE.pipelineId,
      name: 'Imported',
      createdBy: IMPORTER,
    },
    source: 'importer',
    id: NO_STAGE.stageId,
    key: NO_STAGE.stageId,
  });

  await writeRows(run.tx, report, stages, stages.id, items);
};

/**
 * Labels by pipeline. Old erxes copied the shared `pipeline_labels` into each card type's
 * collection, so the same id comes several times; a label with another's name and colour in
 * the same pipeline merges into it (`aliases`), and deals take the kept id.
 */
export const importLabels = async (run: Run) => {
  const { report, context } = run;
  const known = await idsIn(run, 'sales_pipelines');
  const items: Pending<typeof labels.$inferInsert>[] = [];
  const taken = new Set<string>();
  const byKey = new Map<string, string>();

  for (const source of [
    'erxes.sales_pipeline_labels',
    'erxes.pipeline_labels',
    'erxes.purchases_pipeline_labels',
    'erxes.growthhacks_pipeline_labels',
    'erxes_office.pipeline_labels',
  ]) {
    for await (const document of documents(run, source)) {
      report.seen(source);

      const id = idOf(document);
      const converted = convertLabel(document, context);

      if ('skip' in converted) report.skip(source, id, converted.skip);
      else if (taken.has(id))
        report.skip(source, id, 'same label already taken from an earlier collection');
      else if (!known.has(converted.row.pipelineId))
        report.skip(source, id, 'pipeline not imported');
      else if (byKey.has(labelKey(converted.row))) {
        taken.add(id);
        report.skip(
          source,
          id,
          'same name and colour as another label in the pipeline: deals take that one',
        );
      } else {
        taken.add(id);
        byKey.set(labelKey(converted.row), id);
        items.push({ ...converted, source, id, key: id });
      }
    }
  }

  await writeRows(run.tx, report, labels, labels.id, items);
};
