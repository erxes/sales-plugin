import { RefreshCw, Search } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { useConfig } from '@/hooks/useConfig';

export interface LogQuery {
  orderNumber: string;
  source: string;
  userId: string;
  startDate: string;
  endDate: string;
}

/** A till user's name in the logs, from the POS's users. */
export const useUserLabel = () => {
  const { config } = useConfig();

  return (userId: string) => {
    const user = config.users.find((one) => one.id === userId);

    return user?.fullName?.trim() || user?.email || userId || 'Тодорхойгүй хэрэглэгч';
  };
};

const OrderNumberSearch = ({
  disabled,
  onSearch,
}: {
  disabled: boolean;
  onSearch: (number: string) => void;
}) => {
  const [typed, setTyped] = useState('');

  return (
    <form
      className="flex items-end gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        onSearch(typed.trim());
      }}
    >
      <div className="w-60 max-w-full space-y-1">
        <Label htmlFor="logOrderNumber">Захиалгын дугаар</Label>
        <Input
          id="logOrderNumber"
          type="search"
          value={typed}
          onChange={(event) => {
            setTyped(event.target.value);

            if (!event.target.value.trim()) onSearch('');
          }}
        />
      </div>
      <Button
        type="submit"
        variant="outline"
        size="icon"
        title="Захиалгаар хайх"
        disabled={disabled}
      >
        <Search size={16} />
      </Button>
    </form>
  );
};

/** The change logs' filters, as the old page had them. */
export const LogFilters = ({
  query,
  invalid,
  loading,
  onChange,
  onRefresh,
}: {
  query: LogQuery;
  invalid: boolean;
  loading: boolean;
  onChange: (change: Partial<LogQuery>) => void;
  onRefresh: () => void;
}) => {
  const { config } = useConfig();
  const userLabel = useUserLabel();

  return (
    <div className="flex flex-wrap items-end gap-3">
      <OrderNumberSearch disabled={invalid} onSearch={(orderNumber) => onChange({ orderNumber })} />
      <div className="w-60 max-w-full space-y-1">
        <Label htmlFor="logSource">Эх үүсвэр</Label>
        <Select value={query.source} onValueChange={(source) => onChange({ source })}>
          <SelectTrigger id="logSource">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Бүх эх үүсвэр</SelectItem>
            <SelectItem value="cart">Сагсны өөрчлөлт</SelectItem>
            <SelectItem value="order">Захиалгын өөрчлөлт</SelectItem>
            <SelectItem value="cover">Хаалтын устгал</SelectItem>
          </SelectContent>
        </Select>
      </div>
      <div className="w-60 space-y-1">
        <Label htmlFor="logUser">Хэрэглэгч</Label>
        <Select value={query.userId} onValueChange={(userId) => onChange({ userId })}>
          <SelectTrigger id="logUser">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Бүх хэрэглэгч</SelectItem>
            {config.users.map((user) => (
              <SelectItem key={user.id} value={user.id}>
                {userLabel(user.id)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <div className="space-y-1">
        <Label htmlFor="logStartDate">Эхлэх огноо</Label>
        <Input
          id="logStartDate"
          type="date"
          value={query.startDate}
          onChange={(event) => onChange({ startDate: event.target.value })}
        />
      </div>
      <div className="space-y-1">
        <Label htmlFor="logEndDate">Дуусах огноо</Label>
        <Input
          id="logEndDate"
          type="date"
          value={query.endDate}
          onChange={(event) => onChange({ endDate: event.target.value })}
        />
      </div>
      <Button
        variant="outline"
        size="icon"
        title="Шинэчлэх"
        disabled={loading || invalid}
        onClick={onRefresh}
      >
        <RefreshCw size={16} />
      </Button>
    </div>
  );
};
