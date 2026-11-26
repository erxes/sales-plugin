import { StoreIcon } from 'lucide-react';
import { useConfig } from '@/hooks/useConfig';
import { formatDate } from '@/lib/dates';
import { initialsOf } from '@/lib/utils';
import { SettingsRow, SettingsSection } from './components/SettingsSection';

const Value = ({ children }: { children: string }) => (
  <span className="text-xs font-medium tabular-nums">{children}</span>
);

/** Who is signed in, and the POS this hub runs for this device. */
export const ProfileSettings = () => {
  const { config, user, isAdmin } = useConfig();
  const name = user.fullName || user.email || '';

  return (
    <>
      <section className="rounded-xl border bg-card">
        <div className="flex items-center gap-3 p-4">
          <div className="flex size-10 flex-none items-center justify-center rounded-full bg-muted text-[13px] font-semibold text-muted-foreground">
            {initialsOf(name)}
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <p className="truncate text-sm font-semibold tracking-tight">{name || '—'}</p>
              <span className="size-1.5 flex-none rounded-full bg-success" aria-label="Нэвтэрсэн" />
            </div>
            {Boolean(user.fullName && user.email) && (
              <p className="truncate text-xs text-muted-foreground">{user.email}</p>
            )}
          </div>
        </div>
      </section>
      <SettingsSection title="Касс" description="Энэ төхөөрөмжийн ПОС" Icon={StoreIcon}>
        <SettingsRow title="Нэр" control={<Value>{config.pos.name.trim() || '—'}</Value>} />
        <SettingsRow title="Эрх" control={<Value>{isAdmin ? 'Админ' : 'Кассчин'}</Value>} />
        <SettingsRow
          title="Сүүлд шинэчилсэн"
          description="erxes-ээс тохиргоо татсан огноо"
          control={<Value>{formatDate(config.pos.lastSyncedAt)}</Value>}
        />
        <SettingsRow
          title="Үүсгэсэн огноо"
          control={<Value>{formatDate(config.pos.createdAt)}</Value>}
        />
      </SettingsSection>
    </>
  );
};
