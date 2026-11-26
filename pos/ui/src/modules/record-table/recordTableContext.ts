import { createContext, use } from 'react';
import type { TableView } from './tableView';

type RecordTableContextValue = TableView & {
  columnSelectorOpen: boolean;
  setColumnSelectorOpen: (open: boolean) => void;
  draggingColumnId: string | null;
  setDraggingColumnId: (id: string | null) => void;
  overColumnId: string | null;
  setOverColumnId: (id: string | null) => void;
  moveColumn: (activeId: string, overId: string) => void;
  setAvailableWidth: (width: number) => void;
};

export const RecordTableContext = createContext<RecordTableContextValue | null>(null);

export const useRecordTable = () => {
  const context = use(RecordTableContext);

  if (!context) throw new Error('useRecordTable must be used within a RecordTable.Provider.');

  return context;
};
