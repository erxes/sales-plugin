import { useQuery } from '@tanstack/react-query';
import { FileBarChart2Icon, PrinterIcon } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useConfig } from '@/hooks/useConfig';
import { dayInput, endOfDay, startOfDay } from '@/lib/dates';
import { formatMoney } from '@/lib/money';
import { orpc } from '@/lib/orpc';
import { HeaderLayout } from '@/modules/header/HeaderLayout';
import { paymentLabel } from '@/modules/payment/labels';

const amountLabel = (type: string, label: (type: string) => string) =>
  type === 'total' ? 'Нийт дүн' : label(type);

/** The daily report: each cashier's paid orders, payments by type and products sold. */
export const ReportPage = () => {
  const { config, currency } = useConfig();
  const today = dayInput(new Date());
  const [from, setFrom] = useState(today);
  const [to, setTo] = useState(today);
  const users = new Map(config.users.map((user) => [user.id, user.fullName ?? user.email ?? '']));

  const { data, error } = useQuery(
    orpc.report.daily.queryOptions({ input: { from: startOfDay(from), to: endOfDay(to) } }),
  );

  return (
    <>
      <HeaderLayout>
        <span className="inline-flex items-end text-sm font-semibold">
          <FileBarChart2Icon className="mr-1" />
          Тайлан
        </span>
      </HeaderLayout>
      <div className="flex-auto overflow-y-auto">
        <div className="mx-auto max-w-xl space-y-4 p-4">
          <div className="flex items-end gap-2 print:hidden">
            <div className="space-y-1">
              <Label htmlFor="report-from">Эхлэх</Label>
              <Input
                id="report-from"
                type="date"
                value={from}
                onChange={(event) => setFrom(event.target.value)}
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="report-to">Дуусах</Label>
              <Input
                id="report-to"
                type="date"
                value={to}
                onChange={(event) => setTo(event.target.value)}
              />
            </div>
            <Button variant="outline" onClick={() => window.print()}>
              <PrinterIcon className="mr-2 h-4 w-4" />
              Хэвлэх
            </Button>
          </div>
          {error && <p className="text-destructive">{error.message}</p>}
          {data?.length === 0 && <p className="text-black/60">Энэ хугацаанд борлуулалт алга</p>}
          {(data ?? []).map((cashier) => (
            <div key={cashier.userId} className="space-y-2 rounded-lg border p-4 text-sm">
              <div className="flex justify-between font-bold">
                <span>{users.get(cashier.userId) || 'Тодорхойгүй'}</span>
                <span>{cashier.count} захиалга</span>
              </div>
              <div className="border-y border-dashed py-2">
                {cashier.amounts.map((one) => (
                  <div key={one.type} className="flex justify-between">
                    <span>{amountLabel(one.type, (type) => paymentLabel(config, type))}</span>
                    <span className="font-semibold">{formatMoney(one.amount, currency)}</span>
                  </div>
                ))}
              </div>
              {cashier.products.map((product) => (
                <div key={product.productId} className="flex justify-between text-xs">
                  <span>
                    {product.name} x{product.quantity}
                  </span>
                  <span>{formatMoney(product.amount, currency)}</span>
                </div>
              ))}
            </div>
          ))}
        </div>
      </div>
    </>
  );
};
