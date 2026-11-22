import { useSetAtom } from 'jotai';
import { ChevronRight, CoinsIcon, type LucideIcon, Wallet } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useActiveOrder } from '@/hooks/useActiveOrder';
import { useConfig } from '@/hooks/useConfig';
import { currentPaymentTypeAtom } from '@/store/ui.store';

const Term = ({
  Icon,
  title,
  type,
  disabled,
}: {
  Icon: LucideIcon;
  title: string;
  type: string;
  disabled: boolean;
}) => {
  const setType = useSetAtom(currentPaymentTypeAtom);

  return (
    <Button
      variant="secondary"
      className="flex items-center bg-transparent text-white p-4 font-semibold text-sm rounded-lg border border-slate-500 h-auto hover:bg-secondary/10 justify-between"
      onClick={() => setType(type)}
      disabled={disabled}
    >
      <span className="flex items-center">
        <Icon className="mr-2" /> {title}
      </span>
      <ChevronRight className="h-5 w-5" />
    </Button>
  );
};

/** Cash and the POS's payment types; loyalty wallets need the internet and are paid in erxes. */
export const SelectPaymentType = () => {
  const { config } = useConfig();
  const { unpaid } = useActiveOrder();
  const types = config.pos.paymentTypes.filter((one) => one.type && !one.walletId);

  return (
    <div className="grid grid-cols-2 gap-2">
      <Term Icon={Wallet} title="Бэлнээр" type="cash" disabled={unpaid <= 0} />
      {types.map((one) => (
        <Term
          Icon={CoinsIcon}
          title={one.title || one.type}
          type={one.type}
          key={one.type}
          disabled={unpaid <= 0}
        />
      ))}
    </div>
  );
};
