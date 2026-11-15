/** Absolute paths: web mounts the plugin at `/sales/*`. */
export const paths = {
  deals: '/sales/deals',
  pipeline: (id: string) => `/sales/deals/${id}`,
  deal: (pipelineId: string, dealId: string) => `/sales/deals/${pipelineId}?deal=${dealId}`,
  posOrders: (posId: string) => `/sales/pos/${posId}/orders`,
  posCovers: (posId: string) => `/sales/pos/${posId}/covers`,
  ebarimtReceipts: '/sales/ebarimt/receipts',
  ebarimtReceipt: (id: string) => `/sales/ebarimt/receipts?receipt=${id}`,
  settings: '/sales/settings',
  settingsBoards: '/sales/settings/boards',
  settingsPipeline: (id: string) => `/sales/settings/pipelines/${id}`,
  settingsPosList: '/sales/settings/pos',
  settingsPos: (id: string) => `/sales/settings/pos/${id}`,
  settingsEbarimt: '/sales/settings/ebarimt',
  settingsTeams: (kind: 'department' | 'branch') => `/sales/settings/teams/${kind}`,
  settingsPlaces: '/sales/settings/places',
};
