import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { onError, toast } from '@/components/ui/use-toast';
import { dayInput, startOfDay } from '@/lib/dates';
import { orpc } from '@/lib/orpc';
import { SettingsButton } from './components/Button';

/** Sends what the hub holds to erxes now, the ones erxes refused included. */
export const SyncOrders = () => {
  const queryClient = useQueryClient();

  const send = useMutation(
    orpc.sync.now.mutationOptions({
      onSuccess: async () => {
        toast({ description: 'Orders have been synced.' });
        await queryClient.invalidateQueries({ queryKey: orpc.sync.key() });
      },
      onError: ({ message }) => onError(message),
    }),
  );

  return (
    <SettingsButton loading={send.isPending} onClick={() => send.mutate({})}>
      Resync order
    </SettingsButton>
  );
};

/** What the hub still has to send to erxes, and what erxes refused and why. */
export const SyncState = () => {
  const { data } = useQuery({ ...orpc.sync.status.queryOptions(), refetchInterval: 10_000 });

  return (
    <div className="w-full space-y-1 pb-5 text-sm">
      <div className="flex flex-wrap gap-2">
        <Badge variant="secondary">Илгээх: {data?.pending ?? 0}</Badge>
        <Badge variant="secondary">Илгээсэн: {data?.synced ?? 0}</Badge>
        <Badge variant={data?.refused.length ? 'destructive' : 'secondary'}>
          Татгалзсан: {data?.refused.length ?? 0}
        </Badge>
        <Badge variant="secondary">Хаалт: {data?.coversWaiting ?? 0}</Badge>
      </div>
      {(data?.refused ?? []).map((one) => (
        <p key={one.id} className="text-destructive">
          {one.number}: {one.error}
        </p>
      ))}
    </div>
  );
};

/**
 * Deletes orders erxes already has, paid before a day, to keep the hub small: for admins. The
 * hub keeps the ones a cash-up still has to count.
 */
export const DeleteOrders = () => {
  const [before, setBefore] = useState(() => dayInput(new Date(Date.now() - 30 * 86_400_000)));

  const remove = useMutation(
    orpc.sync.deleteOrders.mutationOptions({
      onSuccess: ({ deleted }) =>
        toast({ description: `${deleted} order has been deleted successfully` }),
      onError: ({ message }) => onError(message),
    }),
  );

  return (
    <div className="flex w-full items-end gap-2 pb-5">
      <div className="flex-auto space-y-1">
        <Label htmlFor="delete-before">Илгээсэн захиалгыг устгах: энэ өдрөөс өмнөх</Label>
        <Input
          id="delete-before"
          type="date"
          value={before}
          onChange={(event) => setBefore(event.target.value)}
        />
      </div>
      <SettingsButton
        className="w-auto px-4"
        loading={remove.isPending}
        onClick={() => remove.mutate({ before: startOfDay(before) })}
      >
        Delete orders
      </SettingsButton>
    </div>
  );
};
