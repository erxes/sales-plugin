/** `list` with the item at `index` merged with `patch`. */
export const patched = <T extends object>(list: T[], index: number, patch: Partial<T>) =>
  list.map((item, at) => (at === index ? { ...item, ...patch } : item));
