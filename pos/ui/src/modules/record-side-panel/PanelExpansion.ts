import { createContext, use } from 'react';

type PanelExpansion = { expanded: boolean; toggle?: () => void };

/** Whether the side panel fills the screen, and how to toggle it when it can. */
export const PanelExpansionContext = createContext<PanelExpansion>({ expanded: false });

export const usePanelExpansion = () => use(PanelExpansionContext);
