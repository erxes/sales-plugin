import { atomWithStorage } from 'jotai/utils';

/** The kitchen screen's filter: its popover and dialog, and the pages it shows. */
export const PROGRESS_FILTER_ID = 'orders-progress';

// How the kitchen screen looks on this device, kept across reloads as the old client did.
export const showFilterAtom = atomWithStorage('showFilter', false);
export const showItemsAtom = atomWithStorage('showItems', false);
export const columnNumberAtom = atomWithStorage('columnNumber', 2);
