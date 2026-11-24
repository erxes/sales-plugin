import { DownloadCloudIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { formatNum } from '@/lib/money';
import type { CoverDetail } from '@/lib/types';

/** The terminal's settlements as the note shows them: when each was asked, and its answer. */
const notesOf = (results: CoverDetail['terminalResults']) =>
  results
    .map((result) => `${result.createdAt}\n${result.response ?? 'Хариу хүлээгдэж байна'}`)
    .join('\n\n');

/**
 * A bank's card type on a cash-up: what its sales came to against what the cashier counted, and
 * the settlements fetched from its terminal. `invalid` once saving was tried without one.
 */
export const BankAmount = ({
  id,
  title,
  expected,
  value,
  onChange,
  results,
  invalid,
  loading,
  onFetch,
}: {
  /** The note's id, for Save to focus the bank that hasn't settled. */
  id: string;
  title: string;
  expected: number;
  value: string;
  onChange: (value: string) => void;
  results: CoverDetail['terminalResults'];
  invalid: boolean;
  loading: boolean;
  onFetch: () => void;
}) => (
  <Card>
    <div className="flex flex-row items-center justify-between p-4 pt-3">
      <CardTitle>{title}</CardTitle>
      <Button type="button" variant="secondary" size="sm" loading={loading} onClick={onFetch}>
        {!loading && <DownloadCloudIcon className="mr-0.5 h-5 w-5 -translate-x-0.5" />}
        Терминалаас хаалт татах
      </Button>
    </div>
    <CardContent>
      <div className="flex items-center space-x-2 pb-2">
        <div className="w-1/3 space-y-1">
          <Label>Систем дүн</Label>
          <Input disabled value={formatNum(expected)} />
        </div>
        <div className="w-1/3 space-y-1">
          <Label>Зөрүү</Label>
          <Input disabled value={formatNum(expected - (Number(value) || 0))} />
        </div>
        <div className="w-1/3 space-y-1">
          <Label>Бүгд</Label>
          <Input
            type="number"
            aria-label={`${title} бүгд`}
            value={value}
            onChange={(event) => onChange(Number(event.target.value) > 0 ? event.target.value : '')}
          />
        </div>
      </div>
      <div className="w-full space-y-1">
        <Label htmlFor={id}>Tэмдэглэл *</Label>
        <Textarea
          id={id}
          aria-required="true"
          aria-invalid={invalid}
          aria-describedby={invalid ? `${id}-error` : undefined}
          className={invalid ? 'border-destructive' : undefined}
          value={notesOf(results)}
          readOnly
          rows={6}
        />
        {invalid && (
          <p id={`${id}-error`} role="alert" className="text-sm font-medium text-destructive">
            Терминалаас хаалт татаж, тэмдэглэлийг бөглөнө үү.
          </p>
        )}
      </div>
    </CardContent>
  </Card>
);
