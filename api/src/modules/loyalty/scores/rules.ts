import { isNotNull } from 'drizzle-orm';
import { z } from 'zod';
import { permission } from '#/core.ts';
import { audit } from '#/db/core-functions.ts';
import { loyaltyDealRules } from '#/db/schema/scores.ts';
import { callsCore, reads } from '#/orpc.ts';
import { walletsNamed } from '../wallets.ts';
import { assertTierBands } from './campaigns.service.ts';
import { replaceRules, rulesWhere, tierRuleValues } from './rulePlaces.ts';
import { DealRuleRow, TierRuleInput } from './schemas.ts';

// The deal rules as one list. A campaign's points rules are saved with the campaign; the tier
// rules, which name core's wallets, are saved here together, checked with core first.

const tierRules = isNotNull(loyaltyDealRules.walletId);

/** Every rule, oldest first, with the names of where it reaches. */
const list = reads(permission('loyalty.view'), permission('pipeline.manage'))
  .route({
    summary: 'List every deal loyalty rule, oldest first, with the names of where it applies',
  })
  .output(z.array(DealRuleRow))
  .handler(({ context: { tx } }) => rulesWhere(tx));

/** Replaces the tier rules with these: rules left out go, rules with a saved id keep it. */
const saveTiers = callsCore(permission('loyalty_campaign.manage'))
  .route({ summary: 'Replace all deal tier rules with these; rules left out are deleted' })
  .input(z.object({ rules: z.array(TierRuleInput).max(100) }))
  .output(z.array(DealRuleRow))
  .handler(async ({ input, context: { member, inOrg } }) => {
    const wallets = await walletsNamed(
      member.orgId,
      input.rules.map((rule) => rule.walletId),
    );

    for (const rule of input.rules) assertTierBands(wallets, rule.walletId, rule.bands);

    return inOrg(async (tx) => {
      await replaceRules(tx, member, tierRules, input.rules.map(tierRuleValues));

      await audit(tx, member.userId, {
        action: 'loyalty_tier_rules.saved',
        targetType: 'loyalty_deal_rules',
        targetId: member.orgId,
        label: 'Deal tier rules',
        changes: { rules: input.rules.length },
      });

      return rulesWhere(tx, tierRules);
    });
  });

export const dealRuleProcedures = { list, saveTiers };
