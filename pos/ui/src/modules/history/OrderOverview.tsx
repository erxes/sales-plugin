import {
  AlarmClockIcon,
  BanknoteIcon,
  CalendarCheckIcon,
  CalendarClockIcon,
  CalendarIcon,
  CalendarPlusIcon,
  CheckCircleIcon,
  CircleIcon,
  CreditCardIcon,
  GaugeIcon,
  HashIcon,
  LampIcon,
  type LucideIcon,
  LuggageIcon,
  SmartphoneIcon,
  StopCircleIcon,
  StoreIcon,
  TruckIcon,
  Undo2Icon,
  UserCogIcon,
  UserIcon,
  WalletIcon,
} from 'lucide-react';
import { useConfig } from '@/hooks/useConfig';
import { formatDate } from '@/lib/dates';
import { formatMoney } from '@/lib/money';
import type { Order, OrderStatus } from '@/lib/types';
import { paidByType, paymentLabel } from '@/modules/payment/labels';
import { PanelField } from '@/modules/record-side-panel/PanelField';
import { PanelSection } from '@/modules/record-side-panel/PanelSection';
import { StatusBadge, TypeBadge } from './OrderBadges';

const STATUS_ICONS: Record<OrderStatus, LucideIcon> = {
  new: CircleIcon,
  doing: StopCircleIcon,
  reDoing: StopCircleIcon,
  pending: GaugeIcon,
  done: CircleIcon,
  complete: CheckCircleIcon,
  return: Undo2Icon,
};

const TYPE_ICONS: Partial<Record<Order['type'], LucideIcon>> = {
  eat: StoreIcon,
  take: LuggageIcon,
  delivery: TruckIcon,
};

const When = ({ value }: { value: Date | null }) =>
  value && <span className="tabular-nums">{formatDate(value)}</span>;

/** What paid the order: its total, cash, mobile, and each other type it was paid by. */
const OrderPayment = ({ order }: { order: Order }) => {
  const { config, currency } = useConfig();
  const money = (amount: number) => formatMoney(amount, currency);

  return (
    <PanelSection title="Төлбөр" nested>
      <PanelField icon={WalletIcon} label="Нийт дүн">
        <span className="font-semibold tabular-nums">{money(order.totalAmount)}</span>
      </PanelField>
      <PanelField icon={BanknoteIcon} label="Бэлнээр">
        <span className="tabular-nums">{money(order.cashAmount)}</span>
      </PanelField>
      <PanelField icon={SmartphoneIcon} label="Цахимаар">
        <span className="tabular-nums">{money(order.mobileAmount)}</span>
      </PanelField>
      {paidByType(order.paidAmounts).map((paid) => (
        <PanelField key={paid.type} icon={CreditCardIcon} label={paymentLabel(config, paid.type)}>
          <span className="tabular-nums">{money(paid.amount)}</span>
        </PanelField>
      ))}
    </PanelSection>
  );
};

/** The order at a glance: what it is, who made it and for whom, when, and how it was paid. */
export const OrderOverview = ({ order }: { order: Order }) => {
  const { config } = useConfig();
  const cashier = config.users.find((user) => user.id === order.userId);
  const slot = config.slots.find((one) => one.code === order.slotCode);

  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <div className="border-b px-3 pb-2">
        <PanelSection title="Ерөнхий" nested>
          <PanelField icon={HashIcon} label="Захиалгын дугаар">
            <span className="tabular-nums">{order.number}</span>
          </PanelField>
          <PanelField icon={STATUS_ICONS[order.status]} label="Төлөв">
            <StatusBadge status={order.status} />
          </PanelField>
          <PanelField icon={TYPE_ICONS[order.type] ?? StoreIcon} label="Төрөл">
            <TypeBadge type={order.type} />
          </PanelField>
          <PanelField icon={LampIcon} label="Байрлал">
            {slot?.name ?? order.slotCode}
          </PanelField>
          {order.isPre && (
            <PanelField icon={AlarmClockIcon} label="Урьдчилсан">
              Тийм
            </PanelField>
          )}
        </PanelSection>
        <PanelSection title="Хүмүүс" nested>
          <PanelField icon={UserCogIcon} label="Кассчин">
            {cashier?.email ?? cashier?.fullName}
          </PanelField>
          <PanelField icon={UserIcon} label="Харилцагч">
            {order.buyerName}
          </PanelField>
        </PanelSection>
        <PanelSection title="Огноо" nested>
          <PanelField icon={CalendarPlusIcon} label="Үүсгэсэн">
            <When value={order.createdAt} />
          </PanelField>
          <PanelField icon={CalendarIcon} label="Өөрчилсөн">
            <When value={order.updatedAt} />
          </PanelField>
          <PanelField icon={CalendarCheckIcon} label="Төлбөр төлсөн">
            {order.paidAt && <When value={order.paidAt} />}
          </PanelField>
          {order.dueAt && (
            <PanelField icon={CalendarClockIcon} label="Дуусах огноо">
              <When value={order.dueAt} />
            </PanelField>
          )}
        </PanelSection>
        <OrderPayment order={order} />
      </div>
      {order.description && (
        <PanelSection title="Тайлбар">
          <p className="whitespace-pre-wrap px-1 text-xs">{order.description}</p>
        </PanelSection>
      )}
    </div>
  );
};
