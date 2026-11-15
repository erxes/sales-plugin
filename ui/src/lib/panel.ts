import { useQueryState } from 'nuqs';

/**
 * `?<key>=<id>` opens that record in the side panel, `?<key>=new` a blank
 * form, so a reload or a link keeps it. Opening adds a history entry, so Back
 * closes the panel; the filters stay as they are.
 */
export const usePanel = (key: string) => {
  const [openId, setOpenId] = useQueryState(key, { history: 'push' });

  return {
    openId,
    isNew: openId === 'new',
    open: (id: string) => void setOpenId(id),
    close: () => void setOpenId(null),
  };
};
