/** Absolute paths: web mounts the plugin at `/sales/*`. */
export const paths = {
  deals: '/sales/deals',
  pipeline: (id: string) => `/sales/deals/${id}`,
  deal: (pipelineId: string, dealId: string) => `/sales/deals/${pipelineId}?deal=${dealId}`,
  ebarimtReceipts: '/sales/ebarimt/receipts',
  ebarimtReceipt: (id: string) => `/sales/ebarimt/receipts?receipt=${id}`,
  settings: '/sales/settings',
  settingsBoards: '/sales/settings/boards',
  settingsPipeline: (id: string) => `/sales/settings/pipelines/${id}`,
  settingsEbarimt: '/sales/settings/ebarimt',
};
