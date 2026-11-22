CREATE TABLE "sales_loyalty_voucher_campaigns" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"title" text NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"start_date" timestamp with time zone,
	"end_date" timestamp with time zone,
	"finish_date_of_use" timestamp with time zone,
	"voucher_type" text NOT NULL,
	"kind" text,
	"value" double precision DEFAULT 0 NOT NULL,
	"restrictions" jsonb NOT NULL,
	"bonus_product_id" text,
	"bonus_count" integer,
	"owner_limit" integer,
	"owner_limit_period" text DEFAULT 'campaign' NOT NULL,
	"validity_count" integer,
	"validity_unit" text DEFAULT 'month' NOT NULL,
	"buy_score" integer,
	"buy_wallet_id" text,
	"created_by" text NOT NULL,
	"updated_by" text,
	"created_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "sales_loyalty_voucher_campaigns_terms_check" CHECK (("sales_loyalty_voucher_campaigns"."voucher_type" = 'discount' and "sales_loyalty_voucher_campaigns"."kind" is not null)
        or ("sales_loyalty_voucher_campaigns"."voucher_type" = 'bonus' and "sales_loyalty_voucher_campaigns"."kind" is null and "sales_loyalty_voucher_campaigns"."bonus_product_id" is not null and "sales_loyalty_voucher_campaigns"."bonus_count" >= 1)),
	CONSTRAINT "sales_loyalty_voucher_campaigns_limits_check" CHECK (("sales_loyalty_voucher_campaigns"."owner_limit" is null or "sales_loyalty_voucher_campaigns"."owner_limit" >= 1)
        and ("sales_loyalty_voucher_campaigns"."validity_count" is null or "sales_loyalty_voucher_campaigns"."validity_count" >= 1))
);
--> statement-breakpoint
CREATE TABLE "sales_loyalty_voucher_history" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"voucher_id" text NOT NULL,
	"action" text NOT NULL,
	"target_type" text,
	"target_id" text,
	"note" text DEFAULT '' NOT NULL,
	"created_by" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "sales_loyalty_voucher_uses" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"voucher_id" text NOT NULL,
	"target_type" text NOT NULL,
	"target_id" text NOT NULL,
	"quantity" integer DEFAULT 1 NOT NULL,
	"covered_product_ids" text[] DEFAULT '{}'::text[] NOT NULL,
	"redeemed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "sales_loyalty_voucher_uses_quantity_check" CHECK ("sales_loyalty_voucher_uses"."quantity" >= 1)
);
--> statement-breakpoint
CREATE TABLE "sales_loyalty_vouchers" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"campaign_id" text NOT NULL,
	"owner_type" text NOT NULL,
	"owner_id" text NOT NULL,
	"status" text DEFAULT 'new' NOT NULL,
	"voucher_type" text NOT NULL,
	"kind" text,
	"value" double precision DEFAULT 0 NOT NULL,
	"restrictions" jsonb NOT NULL,
	"bonus_product_id" text,
	"bonus_count" integer,
	"bonus_used" integer DEFAULT 0 NOT NULL,
	"ends_at" timestamp with time zone,
	"source" text DEFAULT 'manual' NOT NULL,
	"source_id" text,
	"used_at" timestamp with time zone,
	"cancelled_at" timestamp with time zone,
	"cancelled_by" text,
	"cancel_reason" text,
	"created_by" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "sales_loyalty_vouchers_terms_check" CHECK (("sales_loyalty_vouchers"."voucher_type" = 'discount' and "sales_loyalty_vouchers"."kind" is not null)
        or ("sales_loyalty_vouchers"."voucher_type" = 'bonus' and "sales_loyalty_vouchers"."kind" is null and "sales_loyalty_vouchers"."bonus_product_id" is not null
          and "sales_loyalty_vouchers"."bonus_count" >= 1 and "sales_loyalty_vouchers"."bonus_used" between 0 and "sales_loyalty_vouchers"."bonus_count"))
);
--> statement-breakpoint
CREATE UNIQUE INDEX "sales_loyalty_voucher_campaigns_org_id_key" ON "sales_loyalty_voucher_campaigns" USING btree ("org_id","id");
--> statement-breakpoint
CREATE UNIQUE INDEX "sales_loyalty_vouchers_org_id_key" ON "sales_loyalty_vouchers" USING btree ("org_id","id");
--> statement-breakpoint
ALTER TABLE "sales_loyalty_assignments" DROP CONSTRAINT "sales_loyalty_assignments_reward_check";
--> statement-breakpoint
ALTER TABLE "sales_loyalty_assignment_awards" ADD COLUMN "voucher_id" text;
--> statement-breakpoint
ALTER TABLE "sales_loyalty_assignments" ADD COLUMN "voucher_campaign_id" text;
--> statement-breakpoint
ALTER TABLE "sales_deal_lines" ADD COLUMN "voucher_discount" bigint DEFAULT 0 NOT NULL;
--> statement-breakpoint
ALTER TABLE "sales_pos" ADD COLUMN "accept_vouchers" boolean DEFAULT false NOT NULL;
--> statement-breakpoint
ALTER TABLE "sales_loyalty_voucher_campaigns" ADD CONSTRAINT "sales_loyalty_voucher_campaigns_buy_wallet_fk" FOREIGN KEY ("org_id","buy_wallet_id") REFERENCES "public"."sales_loyalty_wallets"("org_id","id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "sales_loyalty_voucher_history" ADD CONSTRAINT "sales_loyalty_voucher_history_voucher_fk" FOREIGN KEY ("org_id","voucher_id") REFERENCES "public"."sales_loyalty_vouchers"("org_id","id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "sales_loyalty_voucher_uses" ADD CONSTRAINT "sales_loyalty_voucher_uses_voucher_fk" FOREIGN KEY ("org_id","voucher_id") REFERENCES "public"."sales_loyalty_vouchers"("org_id","id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "sales_loyalty_vouchers" ADD CONSTRAINT "sales_loyalty_vouchers_campaign_fk" FOREIGN KEY ("org_id","campaign_id") REFERENCES "public"."sales_loyalty_voucher_campaigns"("org_id","id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
CREATE INDEX "sales_loyalty_voucher_campaigns_org_created_idx" ON "sales_loyalty_voucher_campaigns" USING btree ("org_id","created_at");
--> statement-breakpoint
CREATE INDEX "sales_loyalty_voucher_history_org_voucher_idx" ON "sales_loyalty_voucher_history" USING btree ("org_id","voucher_id","created_at");
--> statement-breakpoint
CREATE UNIQUE INDEX "sales_loyalty_voucher_uses_org_voucher_target_key" ON "sales_loyalty_voucher_uses" USING btree ("org_id","voucher_id","target_type","target_id");
--> statement-breakpoint
CREATE INDEX "sales_loyalty_voucher_uses_org_target_idx" ON "sales_loyalty_voucher_uses" USING btree ("org_id","target_type","target_id");
--> statement-breakpoint
CREATE INDEX "sales_loyalty_vouchers_org_owner_idx" ON "sales_loyalty_vouchers" USING btree ("org_id","owner_type","owner_id","status");
--> statement-breakpoint
CREATE INDEX "sales_loyalty_vouchers_org_campaign_idx" ON "sales_loyalty_vouchers" USING btree ("org_id","campaign_id","created_at");
--> statement-breakpoint
CREATE INDEX "sales_loyalty_vouchers_org_created_idx" ON "sales_loyalty_vouchers" USING btree ("org_id","created_at");
--> statement-breakpoint
ALTER TABLE "sales_loyalty_assignments" ADD CONSTRAINT "sales_loyalty_assignments_voucher_campaign_fk" FOREIGN KEY ("org_id","voucher_campaign_id") REFERENCES "public"."sales_loyalty_voucher_campaigns"("org_id","id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "sales_loyalty_assignments" ADD CONSTRAINT "sales_loyalty_assignments_reward_check" CHECK (("sales_loyalty_assignments"."reward" = 'points' and "sales_loyalty_assignments"."wallet_id" is not null and "sales_loyalty_assignments"."points" > 0)
        or ("sales_loyalty_assignments"."reward" = 'coupon' and "sales_loyalty_assignments"."coupon_campaign_id" is not null)
        or ("sales_loyalty_assignments"."reward" = 'voucher' and "sales_loyalty_assignments"."voucher_campaign_id" is not null)
        or ("sales_loyalty_assignments"."reward" = 'tier' and "sales_loyalty_assignments"."wallet_id" is not null and "sales_loyalty_assignments"."tier" is not null));
--> statement-breakpoint
SELECT core_enable_tenant_rls('sales_loyalty_voucher_campaigns');
--> statement-breakpoint
SELECT core_enable_tenant_rls('sales_loyalty_vouchers');
--> statement-breakpoint
SELECT core_enable_tenant_rls('sales_loyalty_voucher_uses');
--> statement-breakpoint
SELECT core_enable_tenant_rls('sales_loyalty_voucher_history');
