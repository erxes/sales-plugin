import { useAtom, useSetAtom } from 'jotai';
import { MenuIcon, PanelLeftOpenIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  sidebarOpenAtom,
  sidebarSheetOpenAtom,
  useSidebarMode,
} from '@/modules/sidebar/AppSidebar';

/** Opens the app sidebar when it is collapsed, or its sheet on a narrow screen. */
export const HeaderMenu = () => {
  const [open, setOpen] = useAtom(sidebarOpenAtom);
  const setSheetOpen = useSetAtom(sidebarSheetOpenAtom);
  const { hidden, inline } = useSidebarMode();

  if (hidden || (inline && open)) return null;

  const label = inline ? 'Цэсийг дэлгэх' : 'Цэс';

  return (
    <Button
      aria-label={label}
      title={label}
      className="size-8 shrink-0 p-0"
      variant="ghost"
      onClick={() => (inline ? setOpen(true) : setSheetOpen(true))}
    >
      {inline ? <PanelLeftOpenIcon className="size-4" /> : <MenuIcon className="size-4" />}
    </Button>
  );
};
