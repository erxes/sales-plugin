import type { RouterClient } from '@orpc/server';
import { boardProcedures } from '#/modules/boards/boards.ts';
import { checklistProcedures } from '#/modules/checklists/checklists.ts';
import { dealProcedures } from '#/modules/deals/deals.ts';
import { invoiceProcedures } from '#/modules/deals/invoices.ts';
import { lineFigureProcedures } from '#/modules/deals/line-figures.ts';
import { lineProcedures } from '#/modules/deals/lines.ts';
import { rateProcedures } from '#/modules/deals/rates.ts';
import { receiptProcedures } from '#/modules/ebarimt/receipts.ts';
import { groupProcedures, ruleProcedures } from '#/modules/ebarimt/rules.ts';
import { settingsProcedures } from '#/modules/ebarimt/settings.ts';
import { erkhetSyncProcedures } from '#/modules/erkhet/history.ts';
import { erkhetSettingsProcedures } from '#/modules/erkhet/settings.ts';
import { labelProcedures } from '#/modules/labels/labels.ts';
import { loyaltyAccountProcedures } from '#/modules/loyalty/accounts.ts';
import { loyaltyAssignmentProcedures } from '#/modules/loyalty/assignments/assignments.ts';
import { loyaltyOverviewProcedures } from '#/modules/loyalty/overview.ts';
import { loyaltyWalletProcedures } from '#/modules/loyalty/wallets.ts';
import { scoreCampaignProcedures } from '#/modules/loyalty/scores/campaigns.ts';
import { loyaltyPointProcedures } from '#/modules/loyalty/scores/points.ts';
import { dealRuleProcedures } from '#/modules/loyalty/scores/rules.ts';
import { couponCampaignProcedures } from '#/modules/loyalty/coupons/campaigns.ts';
import { couponProcedures } from '#/modules/loyalty/coupons/coupons.ts';
import { voucherCampaignProcedures } from '#/modules/loyalty/vouchers/campaigns.ts';
import { dealVoucherProcedures } from '#/modules/loyalty/vouchers/deals.ts';
import { voucherProcedures } from '#/modules/loyalty/vouchers/vouchers.ts';
import { me } from '#/modules/me.ts';
import { posCoverProcedures } from '#/modules/pos/covers.ts';
import { posOrderProcedures } from '#/modules/pos/orders.ts';
import { papaProcedures } from '#/modules/papa/papa.ts';
import { paymentProcedures } from '#/modules/payments/payments.ts';
import { placeProcedures } from '#/modules/places/places.ts';
import { posProcedures } from '#/modules/pos/pos.ts';
import { posPasswordProcedures } from '#/modules/pos/passwords.ts';
import { pipelineProcedures } from '#/modules/pipelines/pipelines.ts';
import { fixedValueProcedures } from '#/modules/pricing/fixedValues.ts';
import { planProcedures } from '#/modules/pricing/plans.ts';
import { stageProcedures } from '#/modules/stages/stages.ts';
import { teamProcedures } from '#/modules/teams/teams.ts';

/** Every procedure, served at `/api/rpc/<group>/<name>`. */
export const router = {
  me,
  teams: teamProcedures,
  boards: boardProcedures,
  pipelines: pipelineProcedures,
  stages: stageProcedures,
  labels: labelProcedures,
  deals: dealProcedures,
  dealLines: { ...lineProcedures, ...lineFigureProcedures },
  dealRates: rateProcedures,
  dealInvoices: invoiceProcedures,
  payments: paymentProcedures,
  checklists: checklistProcedures,
  places: placeProcedures,
  pos: posProcedures,
  posPasswords: posPasswordProcedures,
  posOrders: posOrderProcedures,
  posCovers: posCoverProcedures,
  papa: papaProcedures,
  ebarimt: { ...settingsProcedures, ...receiptProcedures },
  ebarimtRules: ruleProcedures,
  ebarimtGroups: groupProcedures,
  erkhet: { ...erkhetSettingsProcedures, ...erkhetSyncProcedures },
  loyaltyOverview: loyaltyOverviewProcedures,
  loyaltyWallets: loyaltyWalletProcedures,
  loyaltyAccounts: loyaltyAccountProcedures,
  loyaltyAssignments: loyaltyAssignmentProcedures,
  scoreCampaigns: scoreCampaignProcedures,
  loyaltyDealRules: dealRuleProcedures,
  loyaltyPoints: loyaltyPointProcedures,
  couponCampaigns: couponCampaignProcedures,
  coupons: couponProcedures,
  voucherCampaigns: voucherCampaignProcedures,
  vouchers: { ...voucherProcedures, ...dealVoucherProcedures },
  pricing: planProcedures,
  pricingFixedValues: fixedValueProcedures,
};

/** The typed client the UI builds (`ui/src/orpc.ts`). */
export type Client = RouterClient<typeof router>;
