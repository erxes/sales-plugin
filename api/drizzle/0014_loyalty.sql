CREATE TABLE "sales_loyalty_coupon_campaigns" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"title" text NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"start_date" timestamp with time zone NOT NULL,
	"end_date" timestamp with time zone NOT NULL,
	"finish_date_of_use" timestamp with time zone,
	"kind" text NOT NULL,
	"value" double precision NOT NULL,
	"code_rule" jsonb NOT NULL,
	"restrictions" jsonb NOT NULL,
	"buy_score" integer,
	"buy_wallet_id" text,
	"created_by" text NOT NULL,
	"updated_by" text,
	"created_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "sales_loyalty_coupon_uses" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"coupon_id" text NOT NULL,
	"target_type" text NOT NULL,
	"target_id" text NOT NULL,
	"owner_type" text,
	"owner_id" text,
	"line_discounts" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"redeemed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "sales_loyalty_coupons" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"campaign_id" text NOT NULL,
	"code" text NOT NULL,
	"usage_limit" integer DEFAULT 1 NOT NULL,
	"usage_count" integer DEFAULT 0 NOT NULL,
	"redemption_limit_per_user" integer,
	"status" text DEFAULT 'new' NOT NULL,
	"created_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "sales_loyalty_coupons_usage_check" CHECK ("sales_loyalty_coupons"."usage_limit" >= 1 and "sales_loyalty_coupons"."usage_count" >= 0)
);
--> statement-breakpoint
CREATE TABLE "sales_loyalty_accounts" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"number" text NOT NULL,
	"owner_type" text NOT NULL,
	"owner_id" text NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"frozen_at" timestamp with time zone,
	"frozen_by" text,
	"frozen_reason" text,
	"created_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "sales_loyalty_balances" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"account_id" text NOT NULL,
	"wallet_id" text NOT NULL,
	"balance" numeric(18, 4) DEFAULT 0 NOT NULL,
	"pending" numeric(18, 4) DEFAULT 0 NOT NULL,
	"tier" text,
	"tier_since" timestamp with time zone,
	"reset_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "sales_loyalty_entries" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"account_id" text NOT NULL,
	"wallet_id" text NOT NULL,
	"owner_type" text NOT NULL,
	"owner_id" text NOT NULL,
	"action" text NOT NULL,
	"points" numeric(18, 4) NOT NULL,
	"balance_before" numeric(18, 4) NOT NULL,
	"campaign_id" text,
	"target_type" text,
	"target_id" text,
	"source_entry_id" text,
	"replaced_by_entry_id" text,
	"lot_dates_from" timestamp with time zone,
	"breakdown" jsonb,
	"description" text,
	"created_by" text,
	"via_type" text,
	"via_id" text,
	"via_name" text,
	"run_id" text,
	"created_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "sales_loyalty_lots" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"account_id" text NOT NULL,
	"wallet_id" text NOT NULL,
	"entry_id" text,
	"amount" numeric(18, 4) NOT NULL,
	"remaining" numeric(18, 4) NOT NULL,
	"available_at" timestamp with time zone NOT NULL,
	"expires_at" timestamp with time zone,
	"status" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "sales_loyalty_period_runs" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"finished_at" timestamp with time zone,
	"status" text DEFAULT 'running' NOT NULL,
	"batches" integer DEFAULT 0 NOT NULL,
	"released" integer DEFAULT 0 NOT NULL,
	"expired" integer DEFAULT 0 NOT NULL,
	"reset" integer DEFAULT 0 NOT NULL,
	"failed" integer DEFAULT 0 NOT NULL,
	"error" text
);
--> statement-breakpoint
CREATE TABLE "sales_loyalty_tier_logs" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"account_id" text NOT NULL,
	"wallet_id" text NOT NULL,
	"owner_type" text NOT NULL,
	"owner_id" text NOT NULL,
	"from_tier" text,
	"to_tier" text,
	"direction" text NOT NULL,
	"created_by" text,
	"via_type" text,
	"via_id" text,
	"via_name" text,
	"run_id" text,
	"target_type" text,
	"target_id" text,
	"target_name" text,
	"created_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "sales_loyalty_wallets" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"name" text NOT NULL,
	"owner_type" text NOT NULL,
	"frozen_blocks" text DEFAULT 'spending' NOT NULL,
	"tiers" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"reset_period" text DEFAULT 'never' NOT NULL,
	"reset_tier_to" text DEFAULT 'keep' NOT NULL,
	"reset_since" timestamp with time zone,
	"reset_last_boundary" timestamp with time zone,
	"expiry_mode" text DEFAULT 'none' NOT NULL,
	"expiry_months" integer,
	"pending_days" integer DEFAULT 0 NOT NULL,
	"currency_ratio" bigint NOT NULL,
	"point_value" bigint NOT NULL,
	"earn_segment_id" text,
	"archived_at" timestamp with time zone,
	"created_by" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "sales_pricing_fixed_values" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"plan_id" text NOT NULL,
	"product_id" text NOT NULL,
	"code" text,
	"unit" text,
	"unit_price" bigint DEFAULT 0 NOT NULL,
	"new_price" bigint NOT NULL,
	"created_by" text NOT NULL,
	"updated_by" text,
	"created_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "sales_pricing_plans" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"name" text NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"type" text DEFAULT 'fixed' NOT NULL,
	"value" double precision DEFAULT 0 NOT NULL,
	"price_adjust_type" text DEFAULT 'none' NOT NULL,
	"price_adjust_factor" integer DEFAULT 0 NOT NULL,
	"bonus_product_id" text,
	"priority" text,
	"apply_type" text DEFAULT 'product' NOT NULL,
	"product_ids" text[] DEFAULT '{}'::text[] NOT NULL,
	"exclude_product_ids" text[] DEFAULT '{}'::text[] NOT NULL,
	"bundles" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"category_ids" text[] DEFAULT '{}'::text[] NOT NULL,
	"exclude_category_ids" text[] DEFAULT '{}'::text[] NOT NULL,
	"tag_ids" text[] DEFAULT '{}'::text[] NOT NULL,
	"exclude_tag_ids" text[] DEFAULT '{}'::text[] NOT NULL,
	"segment_ids" text[] DEFAULT '{}'::text[] NOT NULL,
	"customer_ids" text[] DEFAULT '{}'::text[] NOT NULL,
	"customer_tag_ids" text[] DEFAULT '{}'::text[] NOT NULL,
	"customer_exclude_tag_ids" text[] DEFAULT '{}'::text[] NOT NULL,
	"customer_segment_ids" text[] DEFAULT '{}'::text[] NOT NULL,
	"company_ids" text[] DEFAULT '{}'::text[] NOT NULL,
	"company_tag_ids" text[] DEFAULT '{}'::text[] NOT NULL,
	"company_exclude_tag_ids" text[] DEFAULT '{}'::text[] NOT NULL,
	"company_segment_ids" text[] DEFAULT '{}'::text[] NOT NULL,
	"user_ids" text[] DEFAULT '{}'::text[] NOT NULL,
	"broker_customer_ids" text[] DEFAULT '{}'::text[] NOT NULL,
	"broker_customer_tag_ids" text[] DEFAULT '{}'::text[] NOT NULL,
	"broker_customer_exclude_tag_ids" text[] DEFAULT '{}'::text[] NOT NULL,
	"broker_customer_segment_ids" text[] DEFAULT '{}'::text[] NOT NULL,
	"broker_company_ids" text[] DEFAULT '{}'::text[] NOT NULL,
	"broker_company_tag_ids" text[] DEFAULT '{}'::text[] NOT NULL,
	"broker_company_exclude_tag_ids" text[] DEFAULT '{}'::text[] NOT NULL,
	"broker_company_segment_ids" text[] DEFAULT '{}'::text[] NOT NULL,
	"broker_user_ids" text[] DEFAULT '{}'::text[] NOT NULL,
	"start_date" timestamp with time zone,
	"end_date" timestamp with time zone,
	"department_ids" text[] DEFAULT '{}'::text[] NOT NULL,
	"branch_ids" text[] DEFAULT '{}'::text[] NOT NULL,
	"board_id" text,
	"pipeline_id" text,
	"stage_id" text,
	"price_rules" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"quantity_rules" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"expiry_rules" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"condition_rules" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"active_windows" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"closed_dates" text[] DEFAULT '{}'::text[] NOT NULL,
	"schedule_moment" text DEFAULT 'checkout' NOT NULL,
	"created_by" text NOT NULL,
	"updated_by" text,
	"created_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "sales_loyalty_deal_rules" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"reach" text NOT NULL,
	"board_id" text,
	"pipeline_id" text,
	"earn_probability" text,
	"earn_stage_ids" text[] DEFAULT '{}'::text[] NOT NULL,
	"refund_probability" text,
	"refund_stage_ids" text[] DEFAULT '{}'::text[] NOT NULL,
	"campaign_id" text,
	"wallet_id" text,
	"bands" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"only_upgrade" boolean DEFAULT false NOT NULL,
	"created_by" text NOT NULL,
	"updated_by" text,
	"created_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "sales_loyalty_deal_rules_kind_check" CHECK (("sales_loyalty_deal_rules"."campaign_id" is null) <> ("sales_loyalty_deal_rules"."wallet_id" is null))
);
--> statement-breakpoint
CREATE TABLE "sales_loyalty_score_campaigns" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"title" text NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"order" integer DEFAULT 0 NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"wallet_id" text NOT NULL,
	"earn_table" jsonb DEFAULT '{"amountSource":"paid","rounding":"none","rows":[]}'::jsonb NOT NULL,
	"spend_rules" jsonb DEFAULT '{"minBalance":null,"maxShare":null,"step":null}'::jsonb NOT NULL,
	"restrictions" jsonb DEFAULT '{"productIds":[],"excludeProductIds":[],"categoryIds":[],"excludeCategoryIds":[]}'::jsonb NOT NULL,
	"discount_check" boolean DEFAULT false NOT NULL,
	"created_by" text NOT NULL,
	"updated_by" text,
	"created_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "sales_deal_lines" ADD COLUMN "pricing_discount" bigint DEFAULT 0 NOT NULL;
--> statement-breakpoint
ALTER TABLE "sales_deal_lines" ADD COLUMN "bonus" boolean DEFAULT false NOT NULL;
--> statement-breakpoint
ALTER TABLE "sales_pos" ADD COLUMN "accept_coupons" boolean DEFAULT false NOT NULL;
--> statement-breakpoint
ALTER TABLE "sales_pos" ADD COLUMN "earn_campaign_id" text;
--> statement-breakpoint
ALTER TABLE "sales_pos" ADD COLUMN "earn_tier" jsonb;
--> statement-breakpoint
CREATE UNIQUE INDEX "sales_loyalty_coupon_campaigns_org_id_key" ON "sales_loyalty_coupon_campaigns" USING btree ("org_id","id");
--> statement-breakpoint
CREATE INDEX "sales_loyalty_coupon_campaigns_org_created_idx" ON "sales_loyalty_coupon_campaigns" USING btree ("org_id","created_at");
--> statement-breakpoint
CREATE UNIQUE INDEX "sales_loyalty_coupon_uses_org_target_key" ON "sales_loyalty_coupon_uses" USING btree ("org_id","target_type","target_id");
--> statement-breakpoint
CREATE INDEX "sales_loyalty_coupon_uses_org_coupon_idx" ON "sales_loyalty_coupon_uses" USING btree ("org_id","coupon_id","owner_id");
--> statement-breakpoint
CREATE UNIQUE INDEX "sales_loyalty_coupons_org_id_key" ON "sales_loyalty_coupons" USING btree ("org_id","id");
--> statement-breakpoint
CREATE UNIQUE INDEX "sales_loyalty_coupons_org_code_key" ON "sales_loyalty_coupons" USING btree ("org_id","code");
--> statement-breakpoint
CREATE INDEX "sales_loyalty_coupons_org_campaign_idx" ON "sales_loyalty_coupons" USING btree ("org_id","campaign_id");
--> statement-breakpoint
CREATE INDEX "sales_loyalty_coupons_org_created_idx" ON "sales_loyalty_coupons" USING btree ("org_id","created_at");
--> statement-breakpoint
CREATE UNIQUE INDEX "sales_loyalty_accounts_org_id_key" ON "sales_loyalty_accounts" USING btree ("org_id","id");
--> statement-breakpoint
CREATE UNIQUE INDEX "sales_loyalty_accounts_org_number_key" ON "sales_loyalty_accounts" USING btree ("org_id","number");
--> statement-breakpoint
CREATE UNIQUE INDEX "sales_loyalty_accounts_org_owner_key" ON "sales_loyalty_accounts" USING btree ("org_id","owner_type","owner_id");
--> statement-breakpoint
CREATE INDEX "sales_loyalty_accounts_org_created_idx" ON "sales_loyalty_accounts" USING btree ("org_id","created_at","id");
--> statement-breakpoint
CREATE UNIQUE INDEX "sales_loyalty_balances_org_account_wallet_key" ON "sales_loyalty_balances" USING btree ("org_id","account_id","wallet_id");
--> statement-breakpoint
CREATE INDEX "sales_loyalty_balances_org_wallet_idx" ON "sales_loyalty_balances" USING btree ("org_id","wallet_id","tier");
--> statement-breakpoint
CREATE UNIQUE INDEX "sales_loyalty_entries_org_id_key" ON "sales_loyalty_entries" USING btree ("org_id","id");
--> statement-breakpoint
CREATE INDEX "sales_loyalty_entries_org_account_idx" ON "sales_loyalty_entries" USING btree ("org_id","account_id","wallet_id","created_at");
--> statement-breakpoint
CREATE INDEX "sales_loyalty_entries_org_target_idx" ON "sales_loyalty_entries" USING btree ("org_id","target_type","target_id");
--> statement-breakpoint
CREATE INDEX "sales_loyalty_entries_org_source_idx" ON "sales_loyalty_entries" USING btree ("org_id","source_entry_id");
--> statement-breakpoint
CREATE INDEX "sales_loyalty_lots_org_balance_idx" ON "sales_loyalty_lots" USING btree ("org_id","account_id","wallet_id","status") WHERE "sales_loyalty_lots"."status" <> 'closed';
--> statement-breakpoint
CREATE INDEX "sales_loyalty_lots_org_available_idx" ON "sales_loyalty_lots" USING btree ("org_id","available_at") WHERE "sales_loyalty_lots"."status" = 'pending';
--> statement-breakpoint
CREATE INDEX "sales_loyalty_lots_org_expires_idx" ON "sales_loyalty_lots" USING btree ("org_id","expires_at") WHERE "sales_loyalty_lots"."status" = 'available';
--> statement-breakpoint
CREATE INDEX "sales_loyalty_lots_org_entry_idx" ON "sales_loyalty_lots" USING btree ("org_id","entry_id");
--> statement-breakpoint
CREATE INDEX "sales_loyalty_period_runs_org_started_idx" ON "sales_loyalty_period_runs" USING btree ("org_id","started_at");
--> statement-breakpoint
CREATE INDEX "sales_loyalty_tier_logs_org_account_idx" ON "sales_loyalty_tier_logs" USING btree ("org_id","account_id","created_at");
--> statement-breakpoint
CREATE INDEX "sales_loyalty_tier_logs_org_target_idx" ON "sales_loyalty_tier_logs" USING btree ("org_id","target_id");
--> statement-breakpoint
CREATE UNIQUE INDEX "sales_loyalty_wallets_org_id_key" ON "sales_loyalty_wallets" USING btree ("org_id","id");
--> statement-breakpoint
CREATE INDEX "sales_loyalty_wallets_org_created_idx" ON "sales_loyalty_wallets" USING btree ("org_id","created_at");
--> statement-breakpoint
CREATE UNIQUE INDEX "sales_pricing_fixed_values_org_plan_product_key" ON "sales_pricing_fixed_values" USING btree ("org_id","plan_id","product_id");
--> statement-breakpoint
CREATE UNIQUE INDEX "sales_pricing_plans_org_id_key" ON "sales_pricing_plans" USING btree ("org_id","id");
--> statement-breakpoint
CREATE INDEX "sales_pricing_plans_org_updated_idx" ON "sales_pricing_plans" USING btree ("org_id","updated_at","id");
--> statement-breakpoint
CREATE INDEX "sales_pricing_plans_org_active_idx" ON "sales_pricing_plans" USING btree ("org_id","priority") WHERE "sales_pricing_plans"."status" = 'active';
--> statement-breakpoint
CREATE INDEX "sales_loyalty_deal_rules_org_created_idx" ON "sales_loyalty_deal_rules" USING btree ("org_id","created_at");
--> statement-breakpoint
CREATE UNIQUE INDEX "sales_loyalty_score_campaigns_org_id_key" ON "sales_loyalty_score_campaigns" USING btree ("org_id","id");
--> statement-breakpoint
CREATE INDEX "sales_loyalty_score_campaigns_org_order_idx" ON "sales_loyalty_score_campaigns" USING btree ("org_id","order","created_at");
--> statement-breakpoint
ALTER TABLE "sales_loyalty_coupon_campaigns" ADD CONSTRAINT "sales_loyalty_coupon_campaigns_buy_wallet_fk" FOREIGN KEY ("org_id","buy_wallet_id") REFERENCES "public"."sales_loyalty_wallets"("org_id","id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "sales_loyalty_coupon_uses" ADD CONSTRAINT "sales_loyalty_coupon_uses_coupon_fk" FOREIGN KEY ("org_id","coupon_id") REFERENCES "public"."sales_loyalty_coupons"("org_id","id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "sales_loyalty_coupons" ADD CONSTRAINT "sales_loyalty_coupons_campaign_fk" FOREIGN KEY ("org_id","campaign_id") REFERENCES "public"."sales_loyalty_coupon_campaigns"("org_id","id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "sales_loyalty_balances" ADD CONSTRAINT "sales_loyalty_balances_account_fk" FOREIGN KEY ("org_id","account_id") REFERENCES "public"."sales_loyalty_accounts"("org_id","id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "sales_loyalty_balances" ADD CONSTRAINT "sales_loyalty_balances_wallet_fk" FOREIGN KEY ("org_id","wallet_id") REFERENCES "public"."sales_loyalty_wallets"("org_id","id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "sales_loyalty_entries" ADD CONSTRAINT "sales_loyalty_entries_account_fk" FOREIGN KEY ("org_id","account_id") REFERENCES "public"."sales_loyalty_accounts"("org_id","id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "sales_loyalty_entries" ADD CONSTRAINT "sales_loyalty_entries_wallet_fk" FOREIGN KEY ("org_id","wallet_id") REFERENCES "public"."sales_loyalty_wallets"("org_id","id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "sales_loyalty_lots" ADD CONSTRAINT "sales_loyalty_lots_account_fk" FOREIGN KEY ("org_id","account_id") REFERENCES "public"."sales_loyalty_accounts"("org_id","id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "sales_loyalty_lots" ADD CONSTRAINT "sales_loyalty_lots_wallet_fk" FOREIGN KEY ("org_id","wallet_id") REFERENCES "public"."sales_loyalty_wallets"("org_id","id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "sales_loyalty_tier_logs" ADD CONSTRAINT "sales_loyalty_tier_logs_account_fk" FOREIGN KEY ("org_id","account_id") REFERENCES "public"."sales_loyalty_accounts"("org_id","id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "sales_loyalty_tier_logs" ADD CONSTRAINT "sales_loyalty_tier_logs_wallet_fk" FOREIGN KEY ("org_id","wallet_id") REFERENCES "public"."sales_loyalty_wallets"("org_id","id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "sales_pricing_fixed_values" ADD CONSTRAINT "sales_pricing_fixed_values_plan_fk" FOREIGN KEY ("org_id","plan_id") REFERENCES "public"."sales_pricing_plans"("org_id","id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "sales_loyalty_deal_rules" ADD CONSTRAINT "sales_loyalty_deal_rules_campaign_fk" FOREIGN KEY ("org_id","campaign_id") REFERENCES "public"."sales_loyalty_score_campaigns"("org_id","id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "sales_loyalty_deal_rules" ADD CONSTRAINT "sales_loyalty_deal_rules_wallet_fk" FOREIGN KEY ("org_id","wallet_id") REFERENCES "public"."sales_loyalty_wallets"("org_id","id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "sales_loyalty_score_campaigns" ADD CONSTRAINT "sales_loyalty_score_campaigns_wallet_fk" FOREIGN KEY ("org_id","wallet_id") REFERENCES "public"."sales_loyalty_wallets"("org_id","id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
SELECT core_enable_tenant_rls('sales_loyalty_coupon_campaigns');
--> statement-breakpoint
SELECT core_enable_tenant_rls('sales_loyalty_coupon_uses');
--> statement-breakpoint
SELECT core_enable_tenant_rls('sales_loyalty_coupons');
--> statement-breakpoint
SELECT core_enable_tenant_rls('sales_loyalty_accounts');
--> statement-breakpoint
SELECT core_enable_tenant_rls('sales_loyalty_balances');
--> statement-breakpoint
SELECT core_enable_tenant_rls('sales_loyalty_entries');
--> statement-breakpoint
SELECT core_enable_tenant_rls('sales_loyalty_lots');
--> statement-breakpoint
SELECT core_enable_tenant_rls('sales_loyalty_period_runs');
--> statement-breakpoint
SELECT core_enable_tenant_rls('sales_loyalty_tier_logs');
--> statement-breakpoint
SELECT core_enable_tenant_rls('sales_loyalty_wallets');
--> statement-breakpoint
SELECT core_enable_tenant_rls('sales_pricing_fixed_values');
--> statement-breakpoint
SELECT core_enable_tenant_rls('sales_pricing_plans');
--> statement-breakpoint
SELECT core_enable_tenant_rls('sales_loyalty_deal_rules');
--> statement-breakpoint
SELECT core_enable_tenant_rls('sales_loyalty_score_campaigns');
