-- Loyalty's ledger moved to core: wallets, accounts, balances, entries, lots, tier logs and
-- period runs are core's now. No organisation keeps sales loyalty data in production, so these
-- tables go; one that still holds a row stops the migration, so no point is lost unseen.
DO $$
DECLARE
  ledger text;
  held boolean;
BEGIN
  FOREACH ledger IN ARRAY ARRAY['sales_loyalty_wallets', 'sales_loyalty_accounts',
    'sales_loyalty_balances', 'sales_loyalty_entries', 'sales_loyalty_lots',
    'sales_loyalty_tier_logs', 'sales_loyalty_period_runs'] LOOP
    -- Forced row-level security would show this check no organisation's rows.
    EXECUTE format('ALTER TABLE %I NO FORCE ROW LEVEL SECURITY', ledger);
    EXECUTE format('SELECT EXISTS (SELECT FROM %I)', ledger) INTO held;
    IF held THEN
      RAISE EXCEPTION '% still has rows: loyalty moved to core, so move or delete them first', ledger;
    END IF;
  END LOOP;
END $$;--> statement-breakpoint
ALTER TABLE "sales_loyalty_assignments" DROP CONSTRAINT "sales_loyalty_assignments_wallet_fk";--> statement-breakpoint
ALTER TABLE "sales_loyalty_coupon_campaigns" DROP CONSTRAINT "sales_loyalty_coupon_campaigns_buy_wallet_fk";--> statement-breakpoint
ALTER TABLE "sales_loyalty_deal_rules" DROP CONSTRAINT "sales_loyalty_deal_rules_wallet_fk";--> statement-breakpoint
ALTER TABLE "sales_loyalty_score_campaigns" DROP CONSTRAINT "sales_loyalty_score_campaigns_wallet_fk";--> statement-breakpoint
ALTER TABLE "sales_loyalty_voucher_campaigns" DROP CONSTRAINT "sales_loyalty_voucher_campaigns_buy_wallet_fk";--> statement-breakpoint
DROP TABLE "sales_loyalty_lots";--> statement-breakpoint
DROP TABLE "sales_loyalty_entries";--> statement-breakpoint
DROP TABLE "sales_loyalty_tier_logs";--> statement-breakpoint
DROP TABLE "sales_loyalty_balances";--> statement-breakpoint
DROP TABLE "sales_loyalty_period_runs";--> statement-breakpoint
DROP TABLE "sales_loyalty_accounts";--> statement-breakpoint
DROP TABLE "sales_loyalty_wallets";--> statement-breakpoint
ALTER TABLE "sales_loyalty_score_campaigns" ADD COLUMN "earn_segment_id" text;--> statement-breakpoint
CREATE INDEX "sales_deals_org_updated_idx" ON "sales_deals" USING btree ("org_id","updated_at");--> statement-breakpoint
CREATE INDEX "sales_pos_orders_org_updated_idx" ON "sales_pos_orders" USING btree ("org_id","updated_at");
