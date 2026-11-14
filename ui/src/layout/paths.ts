/** Absolute paths: web mounts the plugin at `/sales/*`. */
export const paths = {
  deals: '/sales/deals',
  pipeline: (id: string) => `/sales/deals/${id}`,
  settings: '/sales/settings',
  settingsBoards: '/sales/settings/boards',
  settingsPipeline: (id: string) => `/sales/settings/pipelines/${id}`,
};
