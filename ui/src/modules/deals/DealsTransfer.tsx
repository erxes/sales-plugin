import { orpc as core } from '@erxes/core-contract/client';
import { IconDownload, IconFileImport } from '@tabler/icons-react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Button, toAmountInput, toast, useConfirm } from 'erxes-ui';
import { useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { useMe } from '~/lib/me.ts';
import { nameOf } from '~/lib/people.ts';
import type { Deal, DealListInput, PipelineDetail } from '~/lib/types.ts';
import { client, orpc } from '~/orpc.ts';
import { download, htmlText, type ImportRow, readImport, toCsv } from './dealsCsv.ts';

const PAGE = 1000;

/** At most this many deals in one file. */
const MAX_PAGES = 20;

/** Core reads at most this many records by id at once. */
const BY_ID = 100;

const chunks = <T,>(items: T[], size: number) =>
  Array.from({ length: Math.ceil(items.length / size) }, (_, index) =>
    items.slice(index * size, index * size + size),
  );

/** Every deal the filters match, a page at a time. */
const allDeals = async (input: DealListInput, cursor?: string, page = 0): Promise<Deal[]> => {
  const { items, nextCursor } = await client.deals.export({ ...input, limit: PAGE, cursor });

  if (!nextCursor || page + 1 >= MAX_PAGES) return items;

  return [...items, ...(await allDeals(input, nextCursor, page + 1))];
};

/** Core's records by id, read in batches. */
const byIds = async <T extends { id: string }>(
  ids: (string | null)[],
  read: (ids: string) => Promise<{ data: T[] }>,
) => {
  const wanted = [...new Set(ids.filter((id): id is string => Boolean(id)))];
  const pages = await Promise.all(chunks(wanted, BY_ID).map((page) => read(page.join(','))));

  return new Map(pages.flatMap((page) => page.data).map((row) => [row.id, row]));
};

const dayOf = (date: Date | null) => (date ? date.toISOString().slice(0, 10) : '');

/** The deals as spreadsheet rows, with the names of their people, labels and stage. */
const exportRows = async (deals: Deal[], pipeline: PipelineDetail) => {
  const [members, customers, companies] = await Promise.all([
    byIds(
      deals.flatMap((deal) => deal.assignedUserIds),
      (ids) => core.users.list.call({ ids, limit: BY_ID }),
    ),
    byIds(
      deals.map((deal) => deal.customerId),
      (ids) => core.customers.list.call({ ids, limit: BY_ID }),
    ),
    byIds(
      deals.map((deal) => deal.companyId),
      (ids) => core.companies.list.call({ ids, limit: BY_ID }),
    ),
  ]);

  const labels = new Map(pipeline.labels.map((label) => [label.id, label.name]));

  return deals.map((deal) => {
    const customer = deal.customerId ? customers.get(deal.customerId) : undefined;
    const company = deal.companyId ? companies.get(deal.companyId) : undefined;

    return {
      Number: deal.number ?? '',
      Name: deal.name,
      Stage: deal.stageName,
      Priority: deal.priority ?? '',
      'Start date': dayOf(deal.startDate),
      'Close date': dayOf(deal.closeDate),
      Amount: Number(toAmountInput(deal.totalAmount, deal.currency)),
      Currency: deal.currency,
      Assignees: deal.assignedUserIds
        .map((id) => members.get(id)?.email ?? '')
        .filter(Boolean)
        .join(', '),
      Labels: deal.labelIds.flatMap((id) => labels.get(id) ?? []).join(', '),
      Customer: nameOf(customer),
      'Customer email': customer?.primaryEmail ?? '',
      'Customer phone': customer?.primaryPhone ?? '',
      Company: nameOf(company),
      'Time spent (h)': Math.round(((deal.timeTrack?.spentSeconds ?? 0) / 3600) * 100) / 100,
      Description: htmlText(deal.description),
      'Created at': deal.createdAt.toISOString(),
    };
  });
};

/** "Export": the deals the list shows, as a CSV file. */
export const ExportDealsButton = ({
  pipeline,
  filters,
}: {
  pipeline: PipelineDetail;
  filters: DealListInput;
}) => {
  const { t } = useTranslation('sales');
  const me = useMe();

  const run = useMutation({
    mutationFn: async () => {
      const deals = await allDeals({ ...filters, pipelineId: pipeline.id });

      download(`${pipeline.name}.csv`, toCsv(await exportRows(deals, pipeline)));

      return deals.length;
    },
    onSuccess: (count) =>
      toast({
        title: t('exported-deals', '{{count}} deals exported', {
          count,
          defaultValue_one: '{{count}} deal exported',
        }),
      }),
    onError: (error) =>
      toast({
        variant: 'destructive',
        title: t('export-failed', 'Could not export'),
        description: error.message,
      }),
  });

  if (!me.can('deal.export')) return null;

  return (
    <Button variant="outline" disabled={run.isPending} onClick={() => run.mutate()}>
      <IconDownload />
      {t('export', 'Export')}
    </Button>
  );
};

/** Team members by lower-case email and name, for the file's Assignees column. */
const teamByEmailAndName = async () => {
  const { data } = await core.users.list.call({ isActive: true, limit: BY_ID });

  const entries = data.flatMap((member) => [
    ...(member.email ? [[member.email.toLowerCase(), member.id] as const] : []),
    ...(nameOf(member) ? [[nameOf(member).toLowerCase(), member.id] as const] : []),
  ]);

  return new Map(entries);
};

type ImportError = { line: number; message: string };

/** Sends the rows a batch at a time, one batch after another (each numbers its deals). */
const importInBatches = async (
  pipelineId: string,
  batches: ImportRow[][],
  done = { created: 0, errors: [] as ImportError[] },
): Promise<typeof done> => {
  const [batch, ...rest] = batches;

  if (!batch) return done;

  const result = await client.deals.import({ pipelineId, rows: batch });

  return importInBatches(pipelineId, rest, {
    created: done.created + result.created,
    errors: [...done.errors, ...result.errors],
  });
};

/** Reads a picked file, asks, then imports it; `clear` empties the file input. */
const useImportDeals = (pipeline: PipelineDetail, clear: () => void) => {
  const { t } = useTranslation('sales');
  const queryClient = useQueryClient();
  const { confirm } = useConfirm();

  const run = useMutation({
    mutationFn: async ({ rows, skipped }: ReturnType<typeof readImport>) => {
      const result = await importInBatches(pipeline.id, chunks(rows, BY_ID));

      return { ...result, errors: [...skipped, ...result.errors] };
    },
    onSuccess: async ({ created, errors }) => {
      await queryClient.invalidateQueries({ queryKey: orpc.deals.key() });
      toast({
        variant: errors.length ? 'destructive' : 'default',
        title: t('imported-deals', '{{count}} deals imported', {
          count: created,
          defaultValue_one: '{{count}} deal imported',
        }),
        description: errors.length
          ? t('import-errors', '{{count}} rows were not: see the downloaded file', {
              defaultValue_one: '{{count}} row was not: see the downloaded file',
              count: errors.length,
            })
          : undefined,
      });

      if (errors.length) {
        download(
          `${pipeline.name} - not imported.csv`,
          toCsv(errors.map((error) => ({ Line: error.line, Problem: error.message }))),
        );
      }
    },
    onError: (error) =>
      toast({
        variant: 'destructive',
        title: t('import-failed', 'Could not import'),
        description: error.message,
      }),
    onSettled: clear,
  });

  /** Reads the file, then asks before importing (a cancelled dialog leaves it there). */
  const pick = async (file: File) => {
    const read = readImport(await file.text(), await teamByEmailAndName());

    clear();

    if (!read.rows.length) {
      toast({
        variant: 'destructive',
        title: t('nothing-to-import', 'Nothing to import'),
        description: t('import-needs-name', 'The file needs a header row with a Name column.'),
      });

      return;
    }

    void confirm({
      message: t('confirm-import', 'Import {{count}} deals into {{pipeline}}?', {
        defaultValue_one: 'Import {{count}} deal into {{pipeline}}?',
        count: read.rows.length,
        pipeline: pipeline.name,
      }),
    }).then(() => run.mutate(read));
  };

  return { pick, pending: run.isPending };
};

/**
 * "Import": a CSV file with a header row, columns named as an export names them (Name, Stage,
 * Priority, Start date, Close date, Assignees, Labels, Customer, Customer email, Customer
 * phone, Description). The rows that fail come back as a file of their own.
 */
export const ImportDealsButton = ({ pipeline }: { pipeline: PipelineDetail }) => {
  const { t } = useTranslation('sales');
  const me = useMe();
  const input = useRef<HTMLInputElement>(null);

  const { pick, pending } = useImportDeals(pipeline, () => {
    if (input.current) input.current.value = '';
  });

  if (!me.can('deal.import')) return null;

  return (
    <>
      <input
        ref={input}
        type="file"
        accept=".csv,text/csv"
        className="hidden"
        aria-label={t('import', 'Import')}
        onChange={(event) => {
          const file = event.target.files?.[0];

          if (file) {
            pick(file).catch((error: unknown) =>
              toast({
                variant: 'destructive',
                title: t('import-failed', 'Could not import'),
                description: error instanceof Error ? error.message : undefined,
              }),
            );
          }
        }}
      />
      <Button variant="outline" disabled={pending} onClick={() => input.current?.click()}>
        <IconFileImport />
        {t('import', 'Import')}
      </Button>
    </>
  );
};
