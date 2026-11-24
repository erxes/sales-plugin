import { atom } from 'jotai';
import { atomWithStorage } from 'jotai/utils';
import type { Mode } from '@/lib/constants';

/** The till's layout on this device. */
export const modeAtom = atomWithStorage<Mode>('mode', 'main');

/** The product search and the category picked. */
export const searchAtom = atom('');
export const activeCategoryAtom = atom<string | null>(null);

/** Only products with stock left, when the till shows stock. */
export const toggleRemainderAtom = atom(false);

/** The payment dialog over the till, and the payment type being taken in it. */
export const checkoutDialogOpenAtom = atom(false);
export const currentPaymentTypeAtom = atom<string | null>(null);

/** The restaurant layout's tab: tables, or the menu. */
export const selectedTabAtom = atom<'slots' | 'products'>('slots');

/** The scroll bars' width on this device, in pixels; past 8 they always show, for touch screens. */
export const scrollWidthAtom = atomWithStorage('scrollWidth', 8);

/** The kitchen ticket printed on ordering holds only the lines not printed before. */
export const printOnlyNewItemsAtom = atomWithStorage('printOnlyNewItems', false);

/** This device's Golomt terminal: its id, and its port when it isn't the terminal's usual one. */
export const golomtIdAtom = atomWithStorage('golomtId', '');
export const golomtPortNoAtom = atomWithStorage('golomtPortNo', '');
