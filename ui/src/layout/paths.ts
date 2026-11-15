/** Absolute paths: web mounts the plugin at `/sales/*`. */
export const paths = {
  deals: '/sales/deals',
  pipeline: (id: string) => `/sales/deals/${id}`,
  posOrders: (posId: string) => `/sales/pos/${posId}/orders`,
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
  /** A list entry's settings page; `new` for a blank one. */
  settingsEbarimtStage: (id: string) => `/sales/settings/ebarimt/stages/${id}`,
  settingsEbarimtRules: '/sales/settings/ebarimt/rules',
  settingsEbarimtRule: (id: string) => `/sales/settings/ebarimt/rules/${id}`,
  settingsEbarimtGroups: '/sales/settings/ebarimt/groups',
  settingsEbarimtGroup: (id: string) => `/sales/settings/ebarimt/groups/${id}`,
  settingsTeams: (kind: 'department' | 'branch') => `/sales/settings/teams/${kind}`,
  settingsTeam: (kind: 'department' | 'branch', id: string) =>
    `/sales/settings/teams/${kind}/${id}`,
  settingsPlaces: '/sales/settings/places',
  settingsPlace: (id: string) => `/sales/settings/places/${id}`,
};
