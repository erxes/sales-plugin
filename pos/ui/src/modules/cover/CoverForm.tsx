import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { onError, toast } from '@/components/ui/use-toast';
import { useConfig } from '@/hooks/useConfig';
import { formatDate } from '@/lib/dates';
import { formatMoney, toMajor, toMinor } from '@/lib/money';
import { orpc } from '@/lib/orpc';
import type { Cover } from '@/lib/types';
import { paymentLabel } from '@/modules/payment/labels';
import { cashOf, coverDetails, NOTES } from './coverDetails';

type Counts = Record<number, string>;

const CashCount = ({
  counts,
  onChange,
}: {
  counts: Counts;
  onChange: (counts: Counts) => void;
}) => (
  <div className="grid grid-cols-3 gap-2">
    {NOTES.map((note) => (
      <div key={note} className="flex items-center gap-2">
        <Label htmlFor={`note-${note}`} className="w-16 text-right">
          {note.toLocaleString()} x
        </Label>
        <Input
          id={`note-${note}`}
          inputMode="numeric"
          value={counts[note] ?? ''}
          onChange={(event) =>
            onChange({ ...counts, [note]: event.target.value.replace(/\D/g, '') })
          }
        />
      </div>
    ))}
  </div>
);

/** One payment type of the cash-up: what was sold, what is counted, and the difference. */
const TypeCard = ({
  type,
  expected,
  counted,
  children,
}: {
  type: string;
  expected: number;
  counted: number;
  children: React.ReactNode;
}) => {
  const { config, currency } = useConfig();

  return (
    <Card>
      <CardHeader className="flex-row items-center justify-between space-y-0">
        <CardTitle>{paymentLabel(config, type)}</CardTitle>
        <span className="text-sm">
          Борлуулалт: <b>{formatMoney(expected, currency)}</b>
        </span>
      </CardHeader>
      <CardContent className="space-y-3">
        {children}
        <div className="flex justify-between text-sm">
          <span>Тоолсон: {formatMoney(counted, currency)}</span>
          <span>Зөрүү: {formatMoney(counted - expected, currency)}</span>
        </div>
      </CardContent>
    </Card>
  );
};

const startState = (cover: Cover | undefined, currency: string) => ({
  counts: Object.fromEntries(
    (cover?.details.find((detail) => detail.paidType === 'cash')?.paidSummary ?? []).map((one) => [
      one.kindOfVal,
      String(one.value),
    ]),
  ),
  counted: Object.fromEntries(
    (cover?.details ?? [])
      .filter((one) => one.paidType !== 'cash')
      .map((one) => [one.paidType, String(toMajor(one.counted, currency))]),
  ),
});

const useSaveCover = (onSaved: (cover: Cover) => void) => {
  const queryClient = useQueryClient();

  return useMutation(
    orpc.covers.save.mutationOptions({
      onSuccess: async (saved) => {
        toast({ description: 'Хаалт хадгалагдлаа' });
        await queryClient.invalidateQueries({ queryKey: orpc.covers.key() });
        onSaved(saved);
      },
      onError: ({ message }) => onError(message),
    }),
  );
};

/** Counts a cash-up: cash by notes, each other payment type by its total, against what was sold. */
export const CoverForm = ({
  cover,
  onSaved,
}: {
  cover?: Cover;
  onSaved: (cover: Cover) => void;
}) => {
  const { config, currency } = useConfig();
  const [endAt] = useState(() => cover?.endAt ?? new Date());
  const [counts, setCounts] = useState<Counts>(() => startState(cover, currency).counts);

  const [counted, setCounted] = useState<Record<string, string>>(
    () => startState(cover, currency).counted,
  );

  const [description, setDescription] = useState(cover?.description ?? '');
  const { data } = useQuery(orpc.covers.amounts.queryOptions({ input: { id: cover?.id, endAt } }));
  const expected = new Map((data?.amounts ?? []).map((one) => [one.paidType, one.amount]));
  const types = [...new Set(['cash', ...expected.keys()])];

  const save = useSaveCover(onSaved);

  return (
    <div className="mx-auto max-w-3xl space-y-4 p-4">
      <p className="text-sm text-black/60">
        {formatDate(data?.beginAt ?? null)} — {formatDate(endAt)}
      </p>
      {types.map((type) => (
        <TypeCard
          key={type}
          type={type}
          expected={expected.get(type) ?? 0}
          counted={
            type === 'cash'
              ? cashOf(counts, currency)
              : toMinor(Number(counted[type]) || 0, currency)
          }
        >
          {type === 'cash' ? (
            <CashCount counts={counts} onChange={setCounts} />
          ) : (
            <Input
              aria-label={`${paymentLabel(config, type)} тоолсон`}
              inputMode="decimal"
              value={counted[type] ?? ''}
              onChange={(event) =>
                setCounted({ ...counted, [type]: event.target.value.replace(/[^0-9.]/g, '') })
              }
            />
          )}
        </TypeCard>
      ))}
      <div className="space-y-1">
        <Label htmlFor="cover-description">Тайлбар</Label>
        <Textarea
          id="cover-description"
          value={description}
          onChange={(event) => setDescription(event.target.value)}
        />
      </div>
      <Button
        className="w-full"
        size="lg"
        loading={save.isPending}
        onClick={() =>
          save.mutate({
            id: cover?.id,
            beginAt: data?.beginAt ?? cover?.beginAt ?? new Date(new Date().setHours(0, 0, 0, 0)),
            endAt,
            description: description || null,
            details: coverDetails({ types, expected, counts, counted, currency }),
          })
        }
      >
        Хадгалах
      </Button>
    </div>
  );
};
