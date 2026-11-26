import { useSetAtom } from 'jotai';
import { createContext, use, useMemo, type ReactNode } from 'react';
import {
  filterDialogViewState,
  filterPopoverViewState,
  openDialogState,
  openPopoverState,
} from './filterStates';

type FilterContextValue = {
  id: string;
  /** The key of the list's page, which a filter change sends back to 1. */
  sessionKey?: string;
  resetFilterState: () => void;
  setOpen: (open: boolean) => void;
  setView: (view: string) => void;
  setDialogView: (view: string) => void;
  setOpenDialog: (open: boolean) => void;
};

const FilterContext = createContext<FilterContextValue | null>(null);

export const useFilterContext = () => {
  const context = use(FilterContext);

  if (!context) throw new Error('useFilterContext must be used within a Filter.');

  return context;
};

/** A list's filters: its popover, dialog and bar share their open views through `id`. */
export const FilterProvider = ({
  children,
  id,
  sessionKey,
}: {
  children: ReactNode;
  id: string;
  sessionKey?: string;
}) => {
  const setOpen = useSetAtom(openPopoverState(id));
  const setView = useSetAtom(filterPopoverViewState(id));
  const setDialogView = useSetAtom(filterDialogViewState(id));
  const setOpenDialog = useSetAtom(openDialogState(id));

  const value = useMemo(
    () => ({
      id,
      sessionKey,
      resetFilterState: () => {
        setOpen(false);
        setView('root');
        setDialogView('root');
        setOpenDialog(false);
      },
      setOpen,
      setView,
      setDialogView,
      setOpenDialog,
    }),
    [id, sessionKey, setOpen, setView, setDialogView, setOpenDialog],
  );

  return <FilterContext value={value}>{children}</FilterContext>;
};
