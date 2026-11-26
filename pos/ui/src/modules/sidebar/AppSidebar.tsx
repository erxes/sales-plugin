import { atom, useAtom, useAtomValue } from 'jotai';
import { atomWithStorage } from 'jotai/utils';
import {
  ChartColumnIcon,
  Clock4Icon,
  FileTextIcon,
  HistoryIcon,
  HourglassIcon,
  type LucideIcon,
  PackageIcon,
  PanelLeftCloseIcon,
  SettingsIcon,
  ShoppingCartIcon,
} from 'lucide-react';
import { type PointerEvent, type RefObject, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router';
import { Button } from '@/components/ui/button';
import { Sheet, SheetContent, SheetTitle } from '@/components/ui/sheet';
import {
  SidebarGroup,
  SidebarGroupContent,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
} from '@/components/ui/sidebar';
import { useConfig } from '@/hooks/useConfig';
import { useMediaQuery } from '@/hooks/useMediaQuery';
import { cn } from '@/lib/utils';

const DEFAULT_WIDTH = 240;
const MIN_WIDTH = 180;
const MAX_WIDTH = 480;
const KEYBOARD_STEP = 16;

/** Whether the sidebar is open beside the page on a wide screen, and its width; per device. */
export const sidebarOpenAtom = atomWithStorage('sidebarOpen', true);
const sidebarWidthAtom = atomWithStorage<number | null>('sidebarWidth', null);

/** The sidebar as a sheet over the page, on a narrow screen. */
export const sidebarSheetOpenAtom = atom(false);

/** Pages whose own layout has no room for it. */
const HIDDEN_ON = ['/settings'];

interface Item {
  href: string;
  Icon: LucideIcon;
  label: string;
}

const clampWidth = (value: number) => Math.round(Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, value)));

const useMenu = (): Item[] => {
  const { config, isAdmin } = useConfig();
  const seeReport = isAdmin || Boolean(config.pos.permissionConfig.cashiers?.seeReport);

  return [
    { href: '/', Icon: ShoppingCartIcon, label: 'Борлуулалт' },
    { href: '/history', Icon: HistoryIcon, label: 'Захиалгын түүх' },
    ...(config.pos.kitchenScreen.isActive
      ? [{ href: '/progress', Icon: PackageIcon, label: 'Бэлтгэл' }]
      : []),
    ...(config.pos.waitingScreen.isActive
      ? [{ href: '/waiting', Icon: HourglassIcon, label: 'Хүлээлгэ' }]
      : []),
    ...(isAdmin ? [{ href: '/order-logs', Icon: FileTextIcon, label: 'Өөрчлөлтийн лог' }] : []),
    { href: '/cover', Icon: Clock4Icon, label: 'Хаалт' },
    ...(seeReport ? [{ href: '/report', Icon: ChartColumnIcon, label: 'Тайлан' }] : []),
  ];
};

/** Where the sidebar goes on this page: nowhere, beside it, or (narrow screens) in a sheet. */
export const useSidebarMode = () => {
  const { pathname } = useLocation();
  const isDesktop = useMediaQuery('(min-width: 768px)');
  const hidden = HIDDEN_ON.some((path) => pathname.startsWith(path));

  return { hidden, inline: !hidden && isDesktop };
};

const isActivePath = (pathname: string, href: string) =>
  href === '/' ? pathname === '/' : pathname === href || pathname.startsWith(`${href}/`);

const NavItem = ({ href, Icon, label, onNavigate }: Item & { onNavigate?: () => void }) => {
  const { pathname } = useLocation();

  return (
    <SidebarMenuItem>
      <SidebarMenuButton asChild isActive={isActivePath(pathname, href)}>
        <Link to={href} onClick={onNavigate}>
          <Icon />
          <span className="min-w-0 flex-1 truncate">{label}</span>
        </Link>
      </SidebarMenuButton>
    </SidebarMenuItem>
  );
};

const SidebarNavigation = ({ onNavigate }: { onNavigate?: () => void }) => (
  <SidebarGroup className="px-2 py-1">
    <SidebarGroupContent>
      <SidebarMenu>
        {useMenu().map((item) => (
          <NavItem key={item.href} {...item} onNavigate={onNavigate} />
        ))}
      </SidebarMenu>
    </SidebarGroupContent>
  </SidebarGroup>
);

const SidebarFooter = ({ onNavigate }: { onNavigate?: () => void }) => (
  <div className="shrink-0 border-t px-2 py-1.5">
    <SidebarMenu>
      <NavItem href="/settings" Icon={SettingsIcon} label="Тохиргоо" onNavigate={onNavigate} />
    </SidebarMenu>
  </div>
);

const ResizeHandle = ({
  panelRef,
  onResize,
  onReset,
  onResizingChange,
}: {
  panelRef: RefObject<HTMLElement | null>;
  onResize: (width: number) => void;
  onReset: () => void;
  onResizingChange: (resizing: boolean) => void;
}) => {
  const drag = useRef<{ startX: number; startWidth: number } | null>(null);

  const stopDrag = (event: PointerEvent<HTMLButtonElement>) => {
    if (!drag.current) return;

    drag.current = null;

    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }

    onResizingChange(false);
  };

  return (
    <button
      type="button"
      aria-label="Цэсний өргөнийг өөрчлөх"
      title="Цэсний өргөнийг өөрчлөх"
      className="group/resize absolute inset-y-0 right-0 z-30 w-2 cursor-col-resize touch-none outline-none"
      onDoubleClick={onReset}
      onKeyDown={(event) => {
        const panel = panelRef.current;

        if (!panel || (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight')) return;

        event.preventDefault();
        onResize(
          clampWidth(
            panel.offsetWidth + (event.key === 'ArrowRight' ? KEYBOARD_STEP : -KEYBOARD_STEP),
          ),
        );
      }}
      onPointerCancel={stopDrag}
      onPointerDown={(event) => {
        const panel = panelRef.current;

        if (event.button !== 0 || !panel) return;

        event.preventDefault();
        event.currentTarget.setPointerCapture(event.pointerId);
        drag.current = { startX: event.clientX, startWidth: panel.offsetWidth };
        onResizingChange(true);
      }}
      onPointerMove={(event) => {
        if (!drag.current) return;

        const { startX, startWidth } = drag.current;
        onResize(clampWidth(startWidth + event.clientX - startX));
      }}
      onPointerUp={stopDrag}
    >
      <span className="absolute inset-y-0 right-0 w-0.5 bg-transparent transition-colors duration-150 group-hover/resize:bg-primary/40 group-focus-visible/resize:bg-primary group-active/resize:bg-primary" />
    </button>
  );
};

const DesktopSidebar = () => {
  const [open, setOpen] = useAtom(sidebarOpenAtom);
  const [width, setWidth] = useAtom(sidebarWidthAtom);
  const [resizing, setResizing] = useState(false);
  const asideRef = useRef<HTMLElement>(null);
  const { config } = useConfig();
  const currentWidth = width ?? DEFAULT_WIDTH;

  return (
    <aside
      ref={asideRef}
      aria-hidden={!open}
      className={cn(
        'relative flex shrink-0 flex-col overflow-hidden border-r bg-sidebar print:hidden',
        !resizing &&
          'transition-[width] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none',
        !open && 'border-r-0',
        resizing && 'cursor-col-resize select-none',
      )}
      style={{ width: open ? currentWidth : 0 }}
    >
      <div className="flex h-full flex-col" style={{ minWidth: currentWidth }}>
        <div className="flex h-10 shrink-0 items-center px-2">
          <div className="min-w-0 flex-1 truncate px-2 text-[13px] font-medium leading-4">
            {config.pos.name}
          </div>
          <Button
            aria-label="Цэсийг хураах"
            title="Цэсийг хураах"
            className="size-8 shrink-0 p-0"
            variant="ghost"
            onClick={() => setOpen(false)}
          >
            <PanelLeftCloseIcon className="size-4" />
          </Button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden pb-1">
          <SidebarNavigation />
        </div>
        <SidebarFooter />
      </div>
      {open && (
        <ResizeHandle
          panelRef={asideRef}
          onResize={setWidth}
          onReset={() => setWidth(null)}
          onResizingChange={setResizing}
        />
      )}
    </aside>
  );
};

const MobileSidebar = () => {
  const [open, setOpen] = useAtom(sidebarSheetOpenAtom);
  const { config } = useConfig();
  const close = () => setOpen(false);

  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetContent side="left" className="flex w-72 flex-col gap-0 bg-sidebar p-0 sm:max-w-72">
        <SheetTitle className="p-2 px-4 text-[13px] font-medium leading-4">
          {config.pos.name}
        </SheetTitle>
        <div className="min-h-0 flex-1 overflow-y-auto pb-1">
          <SidebarNavigation onNavigate={close} />
        </div>
        <SidebarFooter onNavigate={close} />
      </SheetContent>
    </Sheet>
  );
};

/** erxes 3.0's app sidebar: the till's pages, beside the page or in a sheet on a narrow screen. */
export const AppSidebar = () => {
  const { hidden, inline } = useSidebarMode();

  if (hidden) return null;

  return inline ? <DesktopSidebar /> : <MobileSidebar />;
};

/** Whether the sidebar shows beside the page now. */
export const useSidebarVisible = () => {
  const open = useAtomValue(sidebarOpenAtom);
  const { inline } = useSidebarMode();

  return inline && open;
};
