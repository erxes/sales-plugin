/** Absolute paths: web mounts the plugin at `/sales/*`. */
export const paths = {
  deals: '/sales/deals',
  pipeline: (id: string) => `/sales/deals/${id}`,
  deal: (pipelineId: string, dealId: string) => `/sales/deals/${pipelineId}?deal=${dealId}`,
  /** A new deal for a customer or company, in the first pipeline. */
  newDeal: (contact: 'customer' | 'company', id: string) =>
    `/sales/deals?deal=new&${contact}=${id}`,
  posOrders: (posId: string) => `/sales/pos/${posId}/orders`,
  posOrder: (posId: string, orderId: string) => `/sales/pos/${posId}/orders?order=${orderId}`,
  posCovers: (posId: string) => `/sales/pos/${posId}/covers`,
  ebarimtReceipts: '/sales/ebarimt/receipts',
  ebarimtReceipt: (id: string) => `/sales/ebarimt/receipts?receipt=${id}`,
  settings: '/sales/settings',
  settingsBoards: '/sales/settings/boards',
  settingsPipeline: (id: string) => `/sales/settings/pipelines/${id}`,
  settingsPosList: '/sales/settings/pos',
  settingsPos: (id: string) => `/sales/settings/pos/${id}`,
  settingsEbarimt: '/sales/settings/ebarimt/general',
  settingsEbarimtStages: '/sales/settings/ebarimt/stages',
  settingsEbarimtRules: '/sales/settings/ebarimt/rules',
  settingsEbarimtGroups: '/sales/settings/ebarimt/groups',
  settingsTeams: (kind: 'department' | 'branch') => `/sales/settings/teams/${kind}`,
  settingsPlaces: '/sales/settings/places',
};
