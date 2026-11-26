import { DownloadCloudIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import type { Bank, Cover, CoverDetail } from '@/lib/types';
import { cn } from '@/lib/utils';
import { paymentLabel } from '@/modules/payment/labels';
import { useConfig } from '@/hooks/useConfig';
import { hasSettled, terminalNoteId } from './settled';
import { CoverBlock } from './coverUi';
import type { TerminalFetch } from './useTerminalFetch';

/** The terminal's settlements as the note shows them: when each was asked, and its answer. */
const notesOf = (results: CoverDetail['terminalResults']) =>
  results
    .map((result) => `${result.createdAt}\n${result.response ?? 'Хариу хүлээгдэж байна'}`)
    .join('\n\n');

/**
 * A bank's card terminal: its settlements fetched onto the cash-up. `invalid` once saving was
 * tried without one.
 */
const BankTerminal = ({
  bank,
  cover,
  checked,
  locked,
  terminal,
}: {
  bank: Bank;
  cover: Cover;
  checked: boolean;
  locked: boolean;
  terminal: TerminalFetch;
}) => {
  const { config } = useConfig();
  const id = terminalNoteId(bank);
  const invalid = checked && !hasSettled(cover, bank);
  const results = cover.details.find((one) => one.paidType === bank)?.terminalResults ?? [];

  return (
    <CoverBlock
      title={paymentLabel(config, bank)}
      description="Терминалын өдрийн хаалт"
      action={
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="h-7 gap-1.5 rounded px-2.5 text-[13px] font-medium"
          loading={terminal.busy}
          disabled={locked}
          onClick={() => terminal.fetchTerminal(bank)}
        >
          {!terminal.busy && <DownloadCloudIcon className="size-4" />}
          Терминалаас татах
        </Button>
      }
    >
      <div className="space-y-1.5">
        <Label htmlFor={id} className="block text-xs text-muted-foreground">
          Терминалын тэмдэглэл <span className="text-destructive">*</span>
        </Label>
        <Textarea
          id={id}
          aria-required="true"
          aria-invalid={invalid}
          aria-describedby={invalid ? `${id}-error` : undefined}
          className={cn(
            'min-h-24 rounded-sm border-0 bg-muted/60 font-mono text-xs shadow-none',
            invalid && 'shadow-focus-destructive',
          )}
          placeholder="Терминалаас хаалт татахад хариу энд харагдана"
          value={notesOf(results)}
          readOnly
          rows={5}
        />
        {invalid && (
          <p id={`${id}-error`} role="alert" className="text-xs font-medium text-destructive">
            Терминалаас хаалт татаж, тэмдэглэлийг бөглөнө үү.
          </p>
        )}
      </div>
    </CoverBlock>
  );
};

/** The banks whose terminals settle at this cash-up, each with its settlements. */
export const CoverTerminals = ({
  banks,
  ...props
}: {
  banks: Bank[];
  cover: Cover;
  checked: boolean;
  locked: boolean;
  terminal: TerminalFetch;
}) => banks.map((bank) => <BankTerminal key={bank} bank={bank} {...props} />);
