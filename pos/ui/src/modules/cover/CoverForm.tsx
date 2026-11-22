import { useMutation, useQueryClient } from '@tanstack/react-query';
import { AlarmCheckIcon } from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { Button } from '@/components/ui/button';
import { ScrollArea } from '@/components/ui/scroll-area';
import { onError, toast } from '@/components/ui/use-toast';
import { useConfig } from '@/hooks/useConfig';
import { toMajor } from '@/lib/money';
import { orpc } from '@/lib/orpc';
import type { Cover } from '@/lib/types';
import { type Counting, CoverAmounts } from './CoverAmounts';
import { CoverDates } from './CoverDates';
import { coverDetails } from './coverDetails';

/** The stretch the cash-up counts, and what each payment type's sales came to in it. */
interface Fetched {
  beginAt: Date;
  endAt: Date;
  expected: Map<string, number>;
}

const fetchedOf = (cover: Cover | undefined): Fetched | null =>
  cover
    ? {
        beginAt: cover.beginAt,
        endAt: cover.endAt,
        expected: new Map(cover.details.map((detail) => [detail.paidType, detail.expected])),
      }
    : null;

const countingOf = (cover: Cover | undefined, currency: string): Counting => ({
  counts: Object.fromEntries(
    (cover?.details.find((detail) => detail.paidType === 'cash')?.paidSummary ?? [])
      .filter((note) => note.value)
      .map((note) => [note.kindOfVal, String(note.value)]),
  ),
  counted: Object.fromEntries(
    (cover?.details ?? [])
      .filter((detail) => detail.paidType !== 'cash' && detail.counted)
      .map((detail) => [detail.paidType, String(toMajor(detail.counted, currency))]),
  ),
  description: cover?.description ?? '',
});

/** Saves the cash-up, then goes back to the list. */
const useSaveCover = () => {
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  return useMutation(
    orpc.covers.save.mutationOptions({
      onSuccess: async () => {
        toast({ description: 'Хаалт хадгалагдлаа' });
        await queryClient.invalidateQueries({ queryKey: orpc.covers.key() });
        void navigate('/cover');
      },
      onError: ({ message }) => onError(message),
    }),
  );
};

/**
 * A cash-up being made or changed: its end, the sales fetched up to it, and what the cashier
 * counted. A confirmed one only shows.
 */
export const CoverForm = ({ cover }: { cover?: Cover }) => {
  const { config, currency } = useConfig();
  const [fetched, setFetched] = useState(() => fetchedOf(cover));
  const [counting, setCounting] = useState(() => countingOf(cover, currency));
  const confirmed = cover?.status === 'confirm';

  const amounts = useMutation({
    mutationFn: (endAt: Date) => orpc.covers.amounts.call({ id: cover?.id, endAt }),
    onSuccess: (found) =>
      setFetched({
        beginAt: found.beginAt,
        endAt: found.endAt,
        expected: new Map(found.amounts.map((one) => [one.paidType, one.amount])),
      }),
    onError: ({ message }) => onError(message),
  });

  const save = useSaveCover();

  const types = [
    ...new Set([
      'cash',
      ...config.pos.paymentTypes.map((one) => one.type),
      ...(fetched?.expected.keys() ?? []),
    ]),
  ];

  return (
    <div className="flex-auto overflow-hidden">
      <ScrollArea className="h-full max-h-full px-5 py-4">
        <div className="flex items-start justify-between">
          <CoverDates
            beginAt={fetched?.beginAt ?? null}
            endAt={fetched?.endAt ?? null}
            disabled={confirmed}
            loading={amounts.isPending}
            onFetch={amounts.mutate}
          />
          {fetched && (
            <Button
              className="mt-4"
              loading={save.isPending}
              disabled={confirmed}
              onClick={() =>
                save.mutate({
                  id: cover?.id,
                  beginAt: fetched.beginAt,
                  endAt: fetched.endAt,
                  description: counting.description || null,
                  details: coverDetails({
                    types,
                    expected: fetched.expected,
                    ...counting,
                    currency,
                  }),
                })
              }
            >
              <AlarmCheckIcon className="mr-1 h-4 w-4 -translate-x-1" />
              Хадгалах
            </Button>
          )}
        </div>
        {fetched && (
          <CoverAmounts
            types={types}
            expected={fetched.expected}
            counting={counting}
            onCounting={setCounting}
            disabled={confirmed}
          />
        )}
      </ScrollArea>
    </div>
  );
};
