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
ALTER TABLE "sales_loyalty_coupon_campaigns" ADD COLUMN "buy_wallet_id" text;--> statement-breakpoint
ALTER TABLE "sales_pos" ADD COLUMN "earn_campaign_id" text;--> statement-breakpoint
ALTER TABLE "sales_pos" ADD COLUMN "earn_tier" jsonb;--> statement-breakpoint
CREATE UNIQUE INDEX "sales_loyalty_score_campaigns_org_id_key" ON "sales_loyalty_score_campaigns" USING btree ("org_id","id");--> statement-breakpoint
ALTER TABLE "sales_loyalty_deal_rules" ADD CONSTRAINT "sales_loyalty_deal_rules_campaign_fk" FOREIGN KEY ("org_id","campaign_id") REFERENCES "public"."sales_loyalty_score_campaigns"("org_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sales_loyalty_deal_rules" ADD CONSTRAINT "sales_loyalty_deal_rules_wallet_fk" FOREIGN KEY ("org_id","wallet_id") REFERENCES "public"."sales_loyalty_wallets"("org_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sales_loyalty_score_campaigns" ADD CONSTRAINT "sales_loyalty_score_campaigns_wallet_fk" FOREIGN KEY ("org_id","wallet_id") REFERENCES "public"."sales_loyalty_wallets"("org_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "sales_loyalty_deal_rules_org_created_idx" ON "sales_loyalty_deal_rules" USING btree ("org_id","created_at");--> statement-breakpoint
CREATE INDEX "sales_loyalty_score_campaigns_org_order_idx" ON "sales_loyalty_score_campaigns" USING btree ("org_id","order","created_at");--> statement-breakpoint
ALTER TABLE "sales_loyalty_coupon_campaigns" ADD CONSTRAINT "sales_loyalty_coupon_campaigns_buy_wallet_fk" FOREIGN KEY ("org_id","buy_wallet_id") REFERENCES "public"."sales_loyalty_wallets"("org_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
SELECT core_enable_tenant_rls('sales_loyalty_deal_rules');
--> statement-breakpoint
SELECT core_enable_tenant_rls('sales_loyalty_score_campaigns');
