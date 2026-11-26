import { TimerResetIcon } from 'lucide-react';
import { z } from 'zod';
import { useQueryState } from '@/hooks/useQueryState';
import { HeaderLayout, HeaderTitle } from '@/modules/header/HeaderLayout';
import { CoverRecord, NEW_COVER } from './CoverRecord';

/** A cash-up filling the page: the one `?id=` names, or a new one without it. */
export const CoverDetailPage = () => {
  const [id] = useQueryState('id', z.string().min(1));

  return (
    <>
      <HeaderLayout>
        <HeaderTitle href="/cover" Icon={TimerResetIcon}>
          Хаалт
        </HeaderTitle>
      </HeaderLayout>
      <div className="flex min-h-0 flex-auto overflow-hidden bg-background">
        <CoverRecord key={id} id={id ?? NEW_COVER} mode="page" />
      </div>
    </>
  );
};
