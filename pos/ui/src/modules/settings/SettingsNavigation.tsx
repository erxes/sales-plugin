import { ChevronLeftIcon } from 'lucide-react';
import { Fragment } from 'react';
import { Link } from 'react-router';
import { cn } from '@/lib/utils';
import { HeaderTitle } from '@/modules/header/HeaderLayout';
import { useSettingsSections } from './useSettingsSections';

const navItemClass =
  'flex h-8 flex-none items-center gap-2 rounded-sm px-2 text-left text-[13px] font-medium transition-colors hover:bg-accent focus-visible:shadow-focus focus-visible:outline-hidden [&>svg]:size-4 [&>svg]:flex-none';

/**
 * The settings' own navigation in place of the app sidebar: the way back to the till, then the
 * sections by group; a scrolling row over the page on a narrow screen.
 */
export const SettingsNavigation = () => {
  const { sections, active, setSection } = useSettingsSections();

  return (
    <aside className="flex w-full flex-none flex-col border-b bg-sidebar md:w-60 md:border-b-0 md:border-r">
      <div className="hidden h-10 flex-none items-center px-4 text-[13px] font-medium md:flex">
        Тохиргоо
      </div>
      <nav
        aria-label="Тохиргоо"
        className="flex gap-1 overflow-x-auto p-2 md:flex-col md:overflow-visible md:pt-0"
      >
        <Link to="/" className={cn(navItemClass, 'text-foreground')}>
          <ChevronLeftIcon aria-hidden />
          Тохиргооноос гарах
        </Link>
        {sections.map((item, index) => {
          const isActive = item.value === active.value;
          const startsGroup = sections[index - 1]?.group !== item.group;

          return (
            <Fragment key={item.value}>
              {startsGroup && <div className="hidden h-2 md:block" />}
              <button
                type="button"
                aria-current={isActive ? 'page' : undefined}
                onClick={() => setSection(item.value)}
                className={cn(
                  navItemClass,
                  isActive
                    ? 'bg-primary/10 text-primary hover:bg-primary/10'
                    : '[&>svg]:text-muted-foreground',
                )}
              >
                <item.icon aria-hidden />
                <span className="whitespace-nowrap">{item.label}</span>
              </button>
            </Fragment>
          );
        })}
      </nav>
    </aside>
  );
};

/** The open section's name over its cards. */
export const SettingsHeader = () => {
  const { active } = useSettingsSections();

  return (
    <div className="flex h-10 flex-none items-center border-b bg-background px-2">
      <HeaderTitle Icon={active.icon}>{active.label}</HeaderTitle>
    </div>
  );
};
