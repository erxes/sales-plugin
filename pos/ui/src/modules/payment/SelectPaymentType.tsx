import { useSetAtom } from 'jotai';
import { CoinsIcon, GiftIcon, type LucideIcon, QrCodeIcon, Wallet } from 'lucide-react';
import { useActiveOrder } from '@/hooks/useActiveOrder';
import { useConfig } from '@/hooks/useConfig';
import { OFFLINE_HINT, useOnline } from '@/hooks/useSyncStatus';
import { currentPaymentTypeAtom } from '@/store/ui.store';
import { GATEWAY_PREFIX } from './labels';
import { usePointsLimit } from './usePointsLimit';

const Term = ({
  Icon,
  title,
  hint,
  type,
  disabled,
}: {
  Icon: LucideIcon;
  title: string;
  hint: string;
  type: string;
  disabled: boolean;
}) => {
  const setType = useSetAtom(currentPaymentTypeAtom);

  return (
    <button
      type="button"
      className="flex h-20 items-center gap-3 rounded-xl border bg-background px-4 text-left transition-[border-color,transform] hover:border-primary/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary active:scale-[0.98] disabled:pointer-events-none disabled:opacity-50"
      onClick={() => setType(type)}
      disabled={disabled}
    >
      <span className="flex size-11 flex-none items-center justify-center rounded-lg bg-primary/10 text-primary">
        <Icon className="size-5" aria-hidden />
      </span>
      <span className="min-w-0">
        <span className="block truncate font-semibold">{title}</span>
        <span className="block truncate text-xs text-muted-foreground">{hint}</span>
      </span>
    </button>
  );
};

/** A points payment type: what the buyer's points may still pay, or why they can't. */
const PointsTerm = ({ title, type }: { title: string; type: string }) => {
  const { maxAmount, hint } = usePointsLimit(type);

  return <Term Icon={GiftIcon} title={title} hint={hint} type={type} disabled={maxAmount <= 0} />;
};

/**
 * Cash, the POS's payment types, the buyer's points and its online gateways (QPay and others);
 * points and gateways need the internet.
 */
export const SelectPaymentType = () => {
  const { config } = useConfig();
  const { unpaid } = useActiveOrder();
  const online = useOnline();
  const types = config.pos.paymentTypes.filter((one) => one.type && !one.walletId);
  const wallets = config.pos.paymentTypes.filter((one) => one.walletId);

  return (
    <>
      <div className="grid grid-cols-2 gap-3">
        <Term
          Icon={Wallet}
          title="Бэлнээр"
          hint="Хариулт тооцно"
          type="cash"
          disabled={unpaid <= 0}
        />
        {types.map((one) => (
          <Term
            Icon={CoinsIcon}
            title={one.title || one.type}
            hint="Карт, терминал"
            type={one.type}
            key={one.type}
            disabled={unpaid <= 0}
          />
        ))}
      </div>
      {wallets.length > 0 && (
        <>
          <p className="pb-2 pt-6 text-sm font-semibold text-muted-foreground">
            Оноогоор · интернэт шаардлагатай
          </p>
          <div className="grid grid-cols-2 gap-3">
            {wallets.map((one) => (
              <PointsTerm key={one.type} title={one.title || one.type} type={one.type} />
            ))}
          </div>
        </>
      )}
      {config.paymentGateways.length > 0 && (
        <>
          <p className="pb-2 pt-6 text-sm font-semibold text-muted-foreground">
            Онлайн төлбөр · интернэт шаардлагатай
          </p>
          <div className="grid grid-cols-2 gap-3">
            {config.paymentGateways.map((gateway) => (
              <Term
                Icon={QrCodeIcon}
                title={gateway.name}
                hint={online ? 'QR код уншуулна' : OFFLINE_HINT}
                type={`${GATEWAY_PREFIX}${gateway.id}`}
                key={gateway.id}
                disabled={unpaid <= 0 || !online}
              />
            ))}
          </div>
        </>
      )}
    </>
  );
};
