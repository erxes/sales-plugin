-- Loyalty points moved to core's loyalty programmes: sales' wallets, accounts, balances, entries,
-- lots, tier logs and period runs go. No organisation keeps sales loyalty data in production; a
-- ledger table that still holds a row stops the migration, so no point is lost unseen.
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
ALTER TABLE "sales_loyalty_assignments" DROP CONSTRAINT "sales_loyalty_assignments_reward_check";--> statement-breakpoint
ALTER TABLE "sales_loyalty_deal_rules" DROP CONSTRAINT "sales_loyalty_deal_rules_kind_check";--> statement-breakpoint
ALTER TABLE "sales_loyalty_assignments" DROP COLUMN "wallet_id";--> statement-breakpoint
ALTER TABLE "sales_loyalty_coupon_campaigns" DROP COLUMN "buy_wallet_id";--> statement-breakpoint
ALTER TABLE "sales_loyalty_deal_rules" DROP COLUMN "wallet_id";--> statement-breakpoint
ALTER TABLE "sales_loyalty_score_campaigns" DROP COLUMN "wallet_id";--> statement-breakpoint
ALTER TABLE "sales_loyalty_voucher_campaigns" DROP COLUMN "buy_wallet_id";--> statement-breakpoint
CREATE TABLE "sales_contact_merges" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"contact_type" text NOT NULL,
	"merged_id" text NOT NULL,
	"kept_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "sales_loyalty_sale_points" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"target_type" text NOT NULL,
	"target_id" text NOT NULL,
	"kind" text NOT NULL,
	"ref" text NOT NULL,
	"program_id" text NOT NULL,
	"owner_type" text NOT NULL,
	"owner_id" text NOT NULL,
	"points" integer DEFAULT 0 NOT NULL,
	"amount" bigint DEFAULT 0 NOT NULL,
	"basis" jsonb,
	"tier" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "sales_loyalty_assignments" ALTER COLUMN "points" SET DATA TYPE integer;--> statement-breakpoint
ALTER TABLE "sales_loyalty_score_campaigns" ALTER COLUMN "earn_table" SET DEFAULT '{"amountSource":"paid","rounding":"floor","rows":[]}'::jsonb;--> statement-breakpoint
ALTER TABLE "sales_loyalty_assignments" ADD COLUMN "program_id" text;--> statement-breakpoint
ALTER TABLE "sales_loyalty_coupon_campaigns" ADD COLUMN "buy_program_id" text;--> statement-breakpoint
ALTER TABLE "sales_loyalty_deal_rules" ADD COLUMN "program_id" text;--> statement-breakpoint
ALTER TABLE "sales_loyalty_score_campaigns" ADD COLUMN "program_id" text NOT NULL;--> statement-breakpoint
ALTER TABLE "sales_loyalty_score_campaigns" ADD COLUMN "money_per_point" bigint;--> statement-breakpoint
ALTER TABLE "sales_loyalty_score_campaigns" ADD COLUMN "earn_segment_id" text;--> statement-breakpoint
ALTER TABLE "sales_loyalty_voucher_campaigns" ADD COLUMN "buy_program_id" text;--> statement-breakpoint
CREATE UNIQUE INDEX "sales_contact_merges_org_merged_key" ON "sales_contact_merges" USING btree ("org_id","contact_type","merged_id");--> statement-breakpoint
CREATE INDEX "sales_contact_merges_org_kept_idx" ON "sales_contact_merges" USING btree ("org_id","contact_type","kept_id");--> statement-breakpoint
CREATE UNIQUE INDEX "sales_loyalty_sale_points_org_key" ON "sales_loyalty_sale_points" USING btree ("org_id","target_type","target_id","kind","ref","owner_type","owner_id");--> statement-breakpoint
CREATE INDEX "sales_loyalty_sale_points_org_owner_idx" ON "sales_loyalty_sale_points" USING btree ("org_id","owner_type","owner_id","kind","ref");--> statement-breakpoint
ALTER TABLE "sales_loyalty_assignments" ADD CONSTRAINT "sales_loyalty_assignments_reward_check" CHECK (("sales_loyalty_assignments"."reward" = 'points' and "sales_loyalty_assignments"."program_id" is not null and "sales_loyalty_assignments"."points" > 0)
        or ("sales_loyalty_assignments"."reward" = 'coupon' and "sales_loyalty_assignments"."coupon_campaign_id" is not null)
        or ("sales_loyalty_assignments"."reward" = 'voucher' and "sales_loyalty_assignments"."voucher_campaign_id" is not null)
        or ("sales_loyalty_assignments"."reward" = 'tier' and "sales_loyalty_assignments"."program_id" is not null and "sales_loyalty_assignments"."tier" is not null));--> statement-breakpoint
ALTER TABLE "sales_loyalty_deal_rules" ADD CONSTRAINT "sales_loyalty_deal_rules_kind_check" CHECK (("sales_loyalty_deal_rules"."campaign_id" is null) <> ("sales_loyalty_deal_rules"."program_id" is null));--> statement-breakpoint
SELECT core_enable_tenant_rls('sales_contact_merges');--> statement-breakpoint
SELECT core_enable_tenant_rls('sales_loyalty_sale_points');
