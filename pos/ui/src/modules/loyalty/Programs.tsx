import type { Outputs } from '@sales/pos-server';
import { format } from 'date-fns';
import { Badge } from 'erxes-ui';
import { formatNum } from '@/lib/money';

type Balance = Outputs['loyalty']['points']['balances'][number];

export const Programs = ({ balances }: { balances: Balance[] }) => (
  <>
    {balances.map((program) => (
      <div key={program.programId} className="flex items-start justify-between gap-2 text-sm">
        <div className="flex min-w-0 items-center gap-1.5">
          <span className="truncate">{program.programName || 'Оноо'}</span>
          {program.tierName && <Badge size="sm">{program.tierName}</Badge>}
        </div>
        <div className="shrink-0 text-right">
          <div className="font-semibold">{formatNum(program.balance)}</div>
          {program.expiringSoon > 0 && program.expiringAt && (
            <div className="text-xs text-warning-text">
              {formatNum(program.expiringSoon)} {format(program.expiringAt, 'yyyy.MM.dd')}-нд дуусна
            </div>
          )}
        </div>
      </div>
    ))}
  </>
);
