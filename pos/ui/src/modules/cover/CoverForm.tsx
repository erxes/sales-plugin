import {
  AlarmCheckIcon,
  CheckIcon,
  CreditCardIcon,
  InfoIcon,
  LandmarkIcon,
  Loader2Icon,
} from 'lucide-react';
import type { ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { useConfig } from '@/hooks/useConfig';
import type { Cover } from '@/lib/types';
import { cn } from '@/lib/utils';
import { RecordSidePanel } from '@/modules/record-side-panel/RecordSidePanel';
import type { RecordSidePanelTab } from '@/modules/record-side-panel/RecordSidePanelTabs';
import { CoverCash } from './CoverCash';
import { CoverDescription } from './CoverDescription';
import { type PaymentRow, paymentRows } from './coverDetails';
import { CoverPayments } from './CoverPayments';
import { CoverPeriod } from './CoverPeriod';
import { CoverTerminals } from './CoverTerminals';
import { CoverTotals } from './CoverTotals';
import { settlingBanks } from './settled';
import type { AutosaveState } from './useAutosave';
import { type CoverFormState, TERMINALS_TAB, useCoverForm } from './useCoverForm';

const AUTOSAVE_LABEL: Record<AutosaveState, string> = {
  idle: 'Өөрчлөлт шууд хадгалагдана',
  saving: 'Хадгалж байна…',
  saved: 'Хадгалагдсан',
};

/** The save bar: whether the counts have saved yet, and Save, which checks and closes. */
const CoverFooter = ({ form }: { form: CoverFormState }) => (
  <div className="flex flex-none flex-col gap-1.5 border-t bg-background p-2">
    <p role="status" className="flex items-center gap-1.5 px-1 text-xs text-muted-foreground">
      {form.autosaveState === 'saving' ? (
        <Loader2Icon className="size-3.5 animate-spin" aria-hidden="true" />
      ) : (
        <CheckIcon className="size-3.5" aria-hidden="true" />
      )}
      {AUTOSAVE_LABEL[form.autosaveState]}
    </p>
    <Button
      className="h-8 w-full gap-1.5 rounded text-[13px] font-medium"
      loading={form.saving}
      disabled={form.locked}
      onClick={form.onSave}
    >
      {!form.saving && <AlarmCheckIcon className="size-4" />}
      Хаалт хадгалах
    </Button>
  </div>
);

/** The period, the cash by notes, the totals and the note, with the save bar under them. */
const CoverOverview = ({
  cover,
  form,
  rows,
}: {
  cover: Cover;
  form: CoverFormState;
  rows: PaymentRow[];
}) => (
  <>
    <div className="min-h-0 flex-1 overflow-y-auto">
      <div className="border-b px-3 pb-2">
        <CoverPeriod
          beginAt={cover.beginAt}
          endAt={cover.endAt}
          locked={form.locked}
          loading={form.amounts.isPending}
          onFetch={form.amounts.mutate}
        />
        <fieldset disabled={form.locked} className="min-w-0">
          <CoverCash
            counts={form.counting.counts}
            onCounts={(counts) => form.onCounting({ ...form.counting, counts })}
          />
        </fieldset>
        <CoverTotals rows={rows} />
      </div>
      <div className="px-3 py-2">
        <CoverDescription
          value={form.counting.description}
          onChange={(description) => form.onCounting({ ...form.counting, description })}
          disabled={form.locked}
          terminal={form.terminal}
        />
      </div>
    </div>
    {cover.status !== 'confirm' && <CoverFooter form={form} />}
  </>
);

const TabBody = ({ locked, children }: { locked: boolean; children: ReactNode }) => (
  <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4 md:px-6">
    <fieldset disabled={locked} className="flex w-full max-w-3xl flex-col gap-6">
      {children}
    </fieldset>
  </div>
);

/**
 * A cash-up being counted: the overview, then the other payment types and the banks' terminals
 * in their own tabs when the POS has them. Expanded, the overview stays on the left.
 */
export const CoverForm = ({
  cover,
  isPage,
  onDone,
}: {
  cover: Cover;
  isPage: boolean;
  onDone: () => void;
}) => {
  const { config, currency } = useConfig();
  const form = useCoverForm(cover, onDone);
  const rows = paymentRows(config, cover, form.counting, currency);
  const others = rows.filter((row) => row.type !== 'cash');
  const banks = settlingBanks(config, form.types);
  const overview = <CoverOverview cover={cover} form={form} rows={rows} />;

  const onCounted = (type: string, counted: number) =>
    form.onCounting({ ...form.counting, counted: { ...form.counting.counted, [type]: counted } });

  const tabs: RecordSidePanelTab[] = [
    ...(others.length
      ? [
          {
            value: 'payments',
            label: 'Бусад төлбөр',
            icon: CreditCardIcon,
            count: others.length,
            content: (
              <TabBody locked={form.locked}>
                <CoverPayments rows={others} onCounted={onCounted} />
              </TabBody>
            ),
          },
        ]
      : []),
    ...(banks.length
      ? [
          {
            value: TERMINALS_TAB,
            label: 'Терминал',
            icon: LandmarkIcon,
            count: banks.length,
            content: (
              <TabBody locked={cover.status === 'confirm'}>
                <CoverTerminals
                  banks={banks}
                  cover={cover}
                  checked={form.checked}
                  locked={form.locked}
                  terminal={form.terminal}
                />
              </TabBody>
            ),
          },
        ]
      : []),
  ];

  if (!tabs[0])
    return (
      <div
        className={cn('flex min-h-0 w-full flex-1 flex-col', isPage && 'mx-auto max-w-xl border-x')}
      >
        {overview}
      </div>
    );

  return (
    <RecordSidePanel.Tabs
      overviewTab="detail"
      overviewHeader={<span className="text-[13px] font-medium">Хаалтын мэдээлэл</span>}
      expandedDefaultTab={tabs[0].value}
      tabs={[{ value: 'detail', label: 'Дэлгэрэнгүй', icon: InfoIcon, content: overview }, ...tabs]}
      value={form.tab}
      onValueChange={form.setTab}
    />
  );
};
