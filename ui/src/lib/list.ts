/** `list` with the item at `index` swapped with its neighbour `by` away; unchanged at an end. */
export const moved = <T>(list: T[], index: number, by: -1 | 1) => {
  const next = [...list];
  const [a, b] = [next[index], next[index + by]];

  if (a === undefined || b === undefined) return list;

  next[index] = b;
  next[index + by] = a;

  return next;
};

/** `list` with the item at `index` merged with `patch`. */
export const patched = <T extends object>(list: T[], index: number, patch: Partial<T>) =>
  list.map((item, at) => (at === index ? { ...item, ...patch } : item));

/** `list` without the item at `index`. */
export const without = <T>(list: T[], index: number) => list.filter((_, at) => at !== index);
