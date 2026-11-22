import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { TimerResetIcon } from 'lucide-react';
import { useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { onError, toast } from '@/components/ui/use-toast';
import { useConfig } from '@/hooks/useConfig';
import { formatDate } from '@/lib/dates';
import { formatMoney } from '@/lib/money';
import { orpc } from '@/lib/orpc';
import type { Cover } from '@/lib/types';
import { HeaderLayout } from '@/modules/header/HeaderLayout';
import { CoverForm } from './CoverForm';

const CoverActions = ({ cover, onEdit }: { cover: Cover; onEdit: () => void }) => {
  const queryClient = useQueryClient();
  const refresh = () => queryClient.invalidateQueries({ queryKey: orpc.covers.key() });

  const confirm = useMutation(
    orpc.covers.confirm.mutationOptions({
      onSuccess: async () => {
        toast({ description: 'Хаалт баталгаажлаа' });
        await refresh();
      },
      onError: ({ message }) => onError(message),
    }),
  );

  const remove = useMutation(
    orpc.covers.remove.mutationOptions({
      onSuccess: refresh,
      onError: ({ message }) => onError(message),
    }),
  );

  if (cover.status === 'confirm') return <Badge className="bg-green-500">Баталгаажсан</Badge>;

  return (
    <div className="flex justify-end gap-2">
      <Button size="sm" variant="outline" onClick={onEdit}>
        Засах
      </Button>
      <Button
        size="sm"
        loading={confirm.isPending}
        onClick={() => confirm.mutate({ id: cover.id })}
      >
        Батлах
      </Button>
      <Button
        size="sm"
        variant="destructive"
        loading={remove.isPending}
        onClick={() => remove.mutate({ id: cover.id })}
      >
        Устгах
      </Button>
    </div>
  );
};

/** Cash-ups: the cashier's (an admin's sees all), and a new one counted against the sales since the last. */
export const CoverPage = () => {
  const { config, currency } = useConfig();
  const [editing, setEditing] = useState<Cover | 'new' | null>(null);
  const { data } = useQuery(orpc.covers.list.queryOptions({ input: {} }));
  const users = new Map(config.users.map((user) => [user.id, user.fullName ?? user.email ?? '']));

  return (
    <>
      <HeaderLayout>
        <div className="flex items-center justify-end gap-3">
          <span className="inline-flex items-end text-sm font-semibold">
            <TimerResetIcon className="mr-1" />
            Хаалт
          </span>
          {editing ? (
            <Button size="sm" variant="outline" onClick={() => setEditing(null)}>
              Жагсаалт
            </Button>
          ) : (
            <Button size="sm" onClick={() => setEditing('new')}>
              Хаалт хийх
            </Button>
          )}
        </div>
      </HeaderLayout>
      <div className="flex-auto overflow-y-auto">
        {editing ? (
          <CoverForm
            cover={editing === 'new' ? undefined : editing}
            onSaved={() => setEditing(null)}
          />
        ) : (
          <div className="mx-4 mt-4 rounded-md border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Эхлэх</TableHead>
                  <TableHead>Дуусах</TableHead>
                  <TableHead>Кассчин</TableHead>
                  <TableHead>Тоолсон</TableHead>
                  <TableHead>Илгээсэн</TableHead>
                  <TableHead />
                </TableRow>
              </TableHeader>
              <TableBody>
                {(data ?? []).map((cover) => (
                  <TableRow key={cover.id}>
                    <TableCell>{formatDate(cover.beginAt)}</TableCell>
                    <TableCell>{formatDate(cover.endAt)}</TableCell>
                    <TableCell>{users.get(cover.userId) ?? '-'}</TableCell>
                    <TableCell>
                      {formatMoney(
                        cover.details.reduce((sum, one) => sum + one.counted, 0),
                        currency,
                      )}
                    </TableCell>
                    <TableCell>
                      {cover.syncState === 'synced' ? 'Тийм' : (cover.syncError ?? 'Үгүй')}
                    </TableCell>
                    <TableCell>
                      <CoverActions cover={cover} onEdit={() => setEditing(cover)} />
                    </TableCell>
                  </TableRow>
                ))}
                {!data?.length && (
                  <TableRow>
                    <TableCell colSpan={6} className="text-center text-black/60">
                      Хаалт хийгээгүй байна
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          </div>
        )}
      </div>
    </>
  );
};
