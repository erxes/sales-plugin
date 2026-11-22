import { TimerResetIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { HeaderLayout } from '@/modules/header/HeaderLayout';

/** The cash-up pages' header: its link back to the list. */
export const CoverLayout = ({ children }: { children: ReactNode }) => (
  <>
    <HeaderLayout>
      <Link className="inline-flex items-end text-sm font-semibold" to="/cover">
        <TimerResetIcon className="mr-1" />
        Хаалт / Cover
      </Link>
    </HeaderLayout>
    {children}
  </>
);
