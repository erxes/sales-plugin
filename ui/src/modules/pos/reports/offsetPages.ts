/** Rows a report loads at a time. */
export const PAGE = 50;

/** The next page's offset, while rows are left to load. */
export const nextOffset = (last: { totalCount: number }, pages: { items: unknown[] }[]) => {
  const loaded = pages.reduce((sum, page) => sum + page.items.length, 0);

  return loaded < last.totalCount ? loaded : undefined;
};

/** The rows of the loaded pages, and the count of them all. */
export const rowsOf = <T>(data: { pages: { items: T[]; totalCount: number }[] } | undefined) => ({
  rows: data?.pages.flatMap((page) => page.items) ?? [],
  totalCount: data?.pages[0]?.totalCount,
});
