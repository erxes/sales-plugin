import type { Client } from '@sales/api';

type Output<T extends (...args: never[]) => unknown> = Awaited<ReturnType<T>>;

export type Board = Output<Client['boards']['list']>[number];

export type Team = Output<Client['teams']['list']>[number];

export type TeamKind = Team['kind'];

export type PipelineDetail = Output<Client['pipelines']['get']>;

export type Stage = Output<Client['stages']['list']>[number];

/** A stage as its pipeline lists it, without the board's counts. */
export type PipelineStage = PipelineDetail['stages'][number];

export type Label = PipelineDetail['labels'][number];

export type Deal = Output<Client['deals']['list']>['items'][number];

export type DealDetail = Output<Client['deals']['get']>;

export type DealLine = DealDetail['lines'][number];

/** An exchange rate a deal holds for one of its other currencies. */
export type DealRate = DealDetail['rates'][number];

/** A product of core's a deal's lines can take, as its pickers list it. */
export type LineProduct = Output<Client['dealLines']['products']>['items'][number];

/** What a seller's payments card offers: core's active gateways and eBarimt configs. */
export type PaymentOptions = Output<Client['payments']['options']>;

/** The gateways a deal's online invoice may go through. */
export type DealGateways = Output<Client['dealInvoices']['gateways']>;

/** An online invoice core's payments made for a deal. */
export type DealInvoice = Output<Client['dealInvoices']['list']>[number];

export type TimelineDeal = Output<Client['deals']['timeline']>['data'][number];

export type Checklist = Output<Client['checklists']['list']>[number];

export type Priority = NonNullable<Deal['priority']>;

export type Probability = Stage['probability'];

export type Pos = Output<Client['pos']['list']>[number];

export type PosDetail = Output<Client['pos']['get']>;

export type PosOrder = Output<Client['posOrders']['list']>['items'][number];

/** The POS reports' rows: a product's sales, an order's line, a buyer's orders, a day or hour. */
export type PosProductSale = Output<Client['posOrders']['products']>['items'][number];

export type PosSoldLine = Output<Client['posOrders']['lines']>['items'][number];

export type PosBuyerOrders = Output<Client['posOrders']['byBuyer']>['items'][number];

export type PosPeriod = Output<Client['posOrders']['summaryByPeriod']>['periods'][number];

export type PosOrderDetail = Output<Client['posOrders']['get']>;

export type PosCover = Output<Client['posCovers']['get']>;

export type OrderStatus = PosOrder['status'];

export type OrderType = PosOrder['type'];

export type PaymentType = PosDetail['paymentTypes'][number];

export type EbarimtSettings = NonNullable<Output<Client['ebarimt']['settings']>>;

export type SettingsInput = Parameters<Client['ebarimt']['saveSettings']>[0];

export type StageConfig = Output<Client['ebarimt']['stageConfigs']>[number];

export type StageConfigInput = Parameters<Client['ebarimt']['saveStageConfig']>[0];

export type Overrides = NonNullable<StageConfigInput['overrides']>;

export type ProductRule = Output<Client['ebarimtRules']['list']>[number];

export type RuleInput = Parameters<Client['ebarimtRules']['create']>[0];

export type ProductGroup = Output<Client['ebarimtGroups']['list']>[number];

export type GroupInput = Parameters<Client['ebarimtGroups']['create']>[0];

export type Receipt = Output<Client['ebarimt']['receipts']>['items'][number];

export type ReceiptDetail = Output<Client['ebarimt']['receipt']>;

export type ReceiptStatus = Receipt['status'];

export type ContentType = Receipt['contentType'];

export type TaxType = NonNullable<ProductRule['taxType']>;

export type PaymentCode = NonNullable<Overrides['paymentCodes']>[string];

export type ErkhetSettings = NonNullable<Output<Client['erkhet']['settings']>>;

export type ErkhetSettingsInput = Parameters<Client['erkhet']['saveSettings']>[0];

export type ErkhetStageConfig = Output<Client['erkhet']['stageConfigs']>[number];

export type ErkhetStageInput = Parameters<Client['erkhet']['saveStageConfig']>[0];

export type ErkhetPosConfig = Output<Client['erkhet']['posConfigs']>[number];

export type ErkhetPosInput = Parameters<Client['erkhet']['savePosConfig']>[0];

export type SyncLog = Output<Client['erkhet']['syncLogs']>['items'][number];

export type PayField = ErkhetSettings['defaultPay'];

export type MoveRule = ErkhetStageConfig['moveRules'][number];

export type Remainder = Output<Client['erkhet']['remainders']>[number];

/** Most urgent first, as the pickers list them. */
export const PRIORITIES = ['critical', 'high', 'normal', 'low'] satisfies Priority[];

export const PROBABILITIES = [
  '10',
  '20',
  '30',
  '40',
  '50',
  '60',
  '70',
  '80',
  '90',
  'won',
  'lost',
] satisfies Probability[];

export type StagePlaces = Output<Client['places']['list']>[number];

export type PlaceRule = StagePlaces['places'][number];

export type PrintRule = NonNullable<StagePlaces['print']>;

export type Slip = Output<Client['places']['slips']>[number];

/** A line once a stage's rules ran on it in a try: whole, or its packages or loose units. */
export type PlacedLine = Output<Client['places']['preview']>[number];

/** What a deal list asks for, without its page. */
export type DealListInput = Omit<Parameters<Client['deals']['list']>[0], 'limit' | 'cursor'>;

/** What an order list asks for, without its page. */
export type OrderListInput = Omit<Parameters<Client['posOrders']['list']>[0], 'limit' | 'cursor'>;

/** What a list's filter bar holds for its query (erxes-ui's `useListFilterParams()`). */
export type ListParams = { filter?: string; search?: string };

export type LoyaltyWallet = Output<Client['loyaltyWallets']['list']>[number];

export type WalletInput = Parameters<Client['loyaltyWallets']['create']>[0];

export type WalletPreview = Output<Client['loyaltyWallets']['preview']>;

export type TierPreview = Output<Client['loyaltyWallets']['previewTiers']>;

export type TierProgress = Output<Client['loyaltyWallets']['tierProgress']>[number];

export type LoyaltyAccountRow = Output<Client['loyaltyAccounts']['list']>['items'][number];

export type LoyaltyAccount = Output<Client['loyaltyAccounts']['get']>;

export type LoyaltyBalance = LoyaltyAccount['balances'][number];

export type LoyaltyEntry = Output<Client['loyaltyAccounts']['entries']>['items'][number];

export type OwnerType = LoyaltyAccount['ownerType'];

export type PricingPlan = Output<Client['pricing']['get']>;

export type PricingPlanInput = Parameters<Client['pricing']['create']>[0];

export type FixedPriceLine = Output<Client['pricingFixedValues']['page']>['items'][number];

export type ActiveWindow = PricingPlan['activeWindows'][number];

/** A sale tried with a plan being edited (`pricing.preview`). */
export type PlanPreview = Output<Client['pricing']['preview']>;

/** A POS order's Papa delivery (`papa.delivery`). */
export type PapaDelivery = NonNullable<Output<Client['papa']['delivery']>>;

export type PapaAccount = NonNullable<Output<Client['papa']['account']>>;

export type PapaReport = Output<Client['papa']['report']>;

/** One delivery sent to Papa, as the deliveries list shows it (`papa.list`). */
export type PapaDeliveryRow = Output<Client['papa']['list']>['items'][number];
