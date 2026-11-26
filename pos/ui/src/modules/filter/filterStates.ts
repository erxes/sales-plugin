import { atom, type PrimitiveAtom } from 'jotai';

/** One atom per filter id, made on first use. */
const atomPerId = <T>(initialValue: T) => {
  const atoms = new Map<string, PrimitiveAtom<T>>();

  return (id: string) => {
    const existing = atoms.get(id);

    if (existing) return existing;

    const created = atom(initialValue);

    atoms.set(id, created);

    return created;
  };
};

export const openPopoverState = atomPerId(false);

/** The popover's view: `root`, or the key of the filter being picked. */
export const filterPopoverViewState = atomPerId('root');

export const openDialogState = atomPerId(false);

export const filterDialogViewState = atomPerId('root');

/** The page of a filtered list, keyed by its filter's `sessionKey`; a filter change goes back to 1. */
export const filterPageState = atomPerId(1);
