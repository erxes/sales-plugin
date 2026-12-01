import { atom } from 'jotai';
import { atomWithStorage } from 'jotai/utils';

export const PROGRESS_FILTER_ID = 'orders-progress';

export const showFilterAtom = atomWithStorage('showFilter', true);

export const kitchenTicketAtom = atom<string | null>(null);
