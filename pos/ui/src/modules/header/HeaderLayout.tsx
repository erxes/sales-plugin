import type { LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { useSidebarVisible } from '@/modules/sidebar/AppSidebar';
import { HeaderLogo } from './HeaderLogo';
import { HeaderMenu } from './HeaderMenu';
import { TillUser } from './TillUser';

const titleClass =
  'inline-flex h-7 min-w-0 items-center gap-2 rounded-md px-2 text-[13px] font-medium leading-4';

/** A page's name in its header, with its icon; a link back to the page when `href` is set. */
export const HeaderTitle = ({
  href,
  Icon,
  children,
}: {
  href?: string;
  Icon: LucideIcon;
  children: ReactNode;
}) => {
  const content = (
    <>
      <Icon className="size-4 flex-none" aria-hidden />
      <span className="truncate">{children}</span>
    </>
  );

  if (!href) return <h1 className={titleClass}>{content}</h1>;

  return (
    <Link to={href} className={`${titleClass} transition-colors hover:bg-accent`}>
      {content}
    </Link>
  );
};

/**
 * erxes 3.0's header for the pages other than the till: the sidebar toggle and logo while the
 * sidebar is closed, the page's title and controls, and the cashier's menu.
 */
export const HeaderLayout = ({
  children,
  hideUser,
}: {
  children?: ReactNode;
  hideUser?: boolean;
}) => {
  const sidebarVisible = useSidebarVisible();

  return (
    <header className="sticky top-0 z-30 flex h-12 flex-none items-center gap-1 border-b bg-background/80 px-2 backdrop-blur-md print:hidden">
      <HeaderMenu />
      {!sidebarVisible && <HeaderLogo />}
      {Boolean(children) && (
        <>
          {!sidebarVisible && <span className="mx-1.5 h-5 w-px flex-none bg-border" aria-hidden />}
          <div className="flex min-w-0 flex-auto items-center gap-2">{children}</div>
        </>
      )}
      {!hideUser && (
        <div className="ml-auto flex min-w-0 flex-none items-center pl-2">
          <TillUser />
        </div>
      )}
    </header>
  );
};
