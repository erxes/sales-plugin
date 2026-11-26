import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import type { TerminalFetch } from './useTerminalFetch';

/** A settlement the hub doesn't have the answer of yet, to keep without calling the terminal. */
const PendingTerminal = ({ terminal }: { terminal: TerminalFetch }) => {
  if (terminal.busy)
    return (
      <p role="status" className="text-xs text-muted-foreground">
        Терминалын хүсэлт боловсруулагдаж байна...
      </p>
    );

  if (!terminal.pending) return null;

  return (
    <div
      role="alert"
      className="space-y-2 rounded-lg border border-warning/40 bg-warning/10 p-3 text-xs text-amber-900 dark:text-amber-200"
    >
      <p>Терминалын үр дүн хадгалагдаж дуусаагүй. Дахин терминал дуудахгүйгээр хадгална уу.</p>
      {!terminal.pending.response && (
        <p>
          Хүсэлт тасарсан тул терминал дээр хаалт хийгдсэн эсэхийг шалгана уу. Тасарсан хүсэлтийг
          тодорхойгүй үр дүнтэйгээр бүртгэнэ.
        </p>
      )}
      <Button type="button" size="sm" onClick={terminal.retryPending}>
        {terminal.pending.response ? 'Үр дүнг дахин хадгалах' : 'Тасарсан хүсэлтийг бүртгэх'}
      </Button>
    </div>
  );
};

/** The cash-up's note, and a terminal's settlement still on its way. */
export const CoverDescription = ({
  value,
  onChange,
  disabled,
  terminal,
}: {
  value: string;
  onChange: (value: string) => void;
  disabled: boolean;
  terminal: TerminalFetch;
}) => (
  <div className="space-y-1.5">
    <Label htmlFor="cover-description" className="block text-xs text-muted-foreground">
      Тэмдэглэл
    </Label>
    <div className="space-y-3">
      <Textarea
        id="cover-description"
        className="min-h-20 resize-none rounded-sm border-0 bg-muted/60 px-2 text-[13px] shadow-none transition-[background-color,box-shadow] placeholder:text-zinc-400 hover:bg-accent focus-visible:bg-background focus-visible:shadow-focus"
        placeholder="Хаалттай холбоотой нэмэлт тайлбар"
        rows={3}
        value={value}
        disabled={disabled}
        onChange={(event) => onChange(event.target.value)}
      />
      <PendingTerminal terminal={terminal} />
    </div>
  </div>
);
