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
ALTER TABLE "sales_pos" ADD COLUMN "accept_coupons" boolean DEFAULT false NOT NULL;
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
ALTER TABLE "sales_loyalty_coupon_uses" ADD CONSTRAINT "sales_loyalty_coupon_uses_coupon_fk" FOREIGN KEY ("org_id","coupon_id") REFERENCES "public"."sales_loyalty_coupons"("org_id","id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "sales_loyalty_coupons" ADD CONSTRAINT "sales_loyalty_coupons_campaign_fk" FOREIGN KEY ("org_id","campaign_id") REFERENCES "public"."sales_loyalty_coupon_campaigns"("org_id","id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
SELECT core_enable_tenant_rls('sales_loyalty_coupon_campaigns');
--> statement-breakpoint
SELECT core_enable_tenant_rls('sales_loyalty_coupons');
--> statement-breakpoint
SELECT core_enable_tenant_rls('sales_loyalty_coupon_uses');
