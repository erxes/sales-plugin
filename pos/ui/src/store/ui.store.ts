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
