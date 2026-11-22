import { atomWithStorage } from 'jotai/utils';

// How the kitchen screen looks on this device, kept across reloads as the old client did.
export const showFilterAtom = atomWithStorage('showFilter', false);
export const showItemsAtom = atomWithStorage('showItems', false);
export const columnNumberAtom = atomWithStorage('columnNumber', 2);
