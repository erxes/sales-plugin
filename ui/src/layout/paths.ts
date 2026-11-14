/** Absolute paths: web mounts the plugin at `/sales/*`. */
export const paths = {
  deals: '/sales/deals',
  pipeline: (id: string) => `/sales/deals/${id}`,
  posOrders: (posId: string) => `/sales/pos/${posId}/orders`,
  posCovers: (posId: string) => `/sales/pos/${posId}/covers`,
  settings: '/sales/settings',
  settingsBoards: '/sales/settings/boards',
  settingsPipeline: (id: string) => `/sales/settings/pipelines/${id}`,
  settingsPosList: '/sales/settings/pos',
  settingsPos: (id: string) => `/sales/settings/pos/${id}`,
};
