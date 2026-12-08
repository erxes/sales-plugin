/** Absolute paths: web mounts the plugin at `/sales/*`. */
export const paths = {
  deals: '/sales/deals',
  pipeline: (id: string) => `/sales/deals/${id}`,
  posOrders: (posId: string) => `/sales/pos/${posId}/orders`,
  posCovers: (posId: string) => `/sales/pos/${posId}/covers`,
  posProducts: (posId: string) => `/sales/pos/${posId}/products`,
  posLines: (posId: string) => `/sales/pos/${posId}/lines`,
  posSummary: (posId: string) => `/sales/pos/${posId}/summary`,
  posBuyers: (posId: string) => `/sales/pos/${posId}/buyers`,
  posDeliveries: (posId: string) => `/sales/pos/${posId}/deliveries`,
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
  /** Core's settings page for branches and departments, outside the plugin. */
  coreStructure: '/settings/structure',
  /** Core's payment gateways and other connections. */
  coreIntegrations: '/settings/integrations',
  /** Core's eBarimt configs. */
  coreEbarimt: '/settings/integrations/ebarimt',
  /** Core's loyalty programmes (Settings › Loyalty programmes), each listing the plugins that use it. */
  coreLoyalty: '/settings/loyalty-programs',
  /** One of core's programmes: its point value, expiry, tiers and plugins. */
  coreLoyaltyProgram: (id: string) => `/settings/loyalty-programs/${encodeURIComponent(id)}`,
  erkhetHistory: '/sales/erkhet/history',
  erkhetRemainders: '/sales/erkhet/remainders',
  settingsErkhet: '/sales/settings/erkhet/general',
  settingsErkhetStages: '/sales/settings/erkhet/stages',
  settingsErkhetStage: (id: string) => `/sales/settings/erkhet/stages/${id}`,
  settingsErkhetPosList: '/sales/settings/erkhet/pos',
  settingsErkhetPos: (id: string) => `/sales/settings/erkhet/pos/${id}`,
  settingsPricing: '/sales/settings/pricing',
  /** A plan's page; `new` for a blank one. */
  settingsPricingPlan: (id: string) => `/sales/settings/pricing/${id}`,
  settingsPapa: '/sales/settings/papa',
  settingsPlaces: '/sales/settings/places',
  settingsPlace: (id: string) => `/sales/settings/places/${id}`,
  coupons: '/sales/loyalty/coupons',
  vouchers: '/sales/loyalty/vouchers',
  loyaltyAssignments: '/sales/loyalty/assignments',
  /** An assignment's page; `new` for a blank one. */
  loyaltyAssignment: (id: string) => `/sales/loyalty/assignments/${id}`,
  settingsCouponCampaigns: '/sales/settings/loyalty/coupons',
  settingsCouponCampaign: (id: string) => `/sales/settings/loyalty/coupons/${id}`,
  settingsVoucherCampaigns: '/sales/settings/loyalty/vouchers',
  /** A voucher campaign's page; `new` for a blank one. */
  settingsVoucherCampaign: (id: string) => `/sales/settings/loyalty/vouchers/${id}`,
  settingsScoreCampaigns: '/sales/settings/loyalty/scores',
  settingsScoreCampaign: (id: string) => `/sales/settings/loyalty/scores/${id}`,
  settingsTierRules: '/sales/settings/loyalty/tier-rules',
};
