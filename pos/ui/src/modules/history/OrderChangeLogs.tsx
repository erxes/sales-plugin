import { useQuery } from '@tanstack/react-query';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { useConfig } from '@/hooks/useConfig';
import { formatDate } from '@/lib/dates';
import { orpc } from '@/lib/orpc';
import { valueText } from '@/modules/logs/LogChanges';
import { useUserLabel } from '@/modules/logs/LogFilters';

const FIELD_LABELS: Record<string, string> = {
  itemActions: 'Барааны үйлдэл',
  items: 'Бараанууд',
  status: 'Төлөв',
  totalAmount: 'Нийт дүн',
  directDiscount: 'Хөнгөлөлт',
  directIsAmount: 'Хөнгөлөлт дүнгээр',
  buyerName: 'Харилцагч',
  type: 'Захиалгын төрөл',
  billType: 'Баримтын төрөл',
  registerNumber: 'Регистрийн дугаар',
  slotCode: 'Ширээ',
  dueAt: 'Дуусах огноо',
  description: 'Тайлбар',
  isPre: 'Урьдчилсан захиалга',
  couponCode: 'Купон',
  returnInfo: 'Буцаалт',
};

const changeText = (value: unknown) => {
  if (typeof value === 'boolean') return value ? 'Тийм' : 'Үгүй';

  return valueText(value);
};

/** Who changed the order and what, newest first: admins see it under the order's detail. */
export const OrderChangeLogs = ({ orderId }: { orderId: string }) => {
  const { isAdmin } = useConfig();
  const userLabel = useUserLabel();

  const { data } = useQuery({
    ...orpc.logs.list.queryOptions({ input: { orderId, perPage: 200 } }),
    enabled: isAdmin,
  });

  const logs = data?.logs ?? [];

  if (!logs.length) return null;

  return (
    <Card>
      <CardHeader className="p-2 pb-1">
        <CardTitle className="text-xs font-medium text-slate-500">Өөрчлөлтийн лог</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3 px-2 pb-2">
        {logs.map((log) => (
          <div key={log.id} className="border-b pb-2 last:border-b-0 last:pb-0">
            <div className="mb-1 text-xs text-slate-500">
              {formatDate(log.occurredAt)} · {userLabel(log.userId)}
            </div>
            <div className="space-y-1">
              {log.changes.map((change) => (
                <div
                  key={`${log.id}-${change.field}`}
                  className="min-w-0 break-words text-sm text-slate-800"
                >
                  <span className="font-semibold">
                    {FIELD_LABELS[change.field] ?? change.field}:
                  </span>{' '}
                  {changeText(change.oldValue)} → {changeText(change.newValue)}
                </div>
              ))}
            </div>
          </div>
        ))}
      </CardContent>
    </Card>
  );
};
