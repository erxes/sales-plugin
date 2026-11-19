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
ALTER TABLE "sales_deal_lines" ADD COLUMN "pricing_discount" bigint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "sales_deal_lines" ADD COLUMN "bonus" boolean DEFAULT false NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "sales_pricing_plans_org_id_key" ON "sales_pricing_plans" USING btree ("org_id","id");--> statement-breakpoint
ALTER TABLE "sales_pricing_fixed_values" ADD CONSTRAINT "sales_pricing_fixed_values_plan_fk" FOREIGN KEY ("org_id","plan_id") REFERENCES "public"."sales_pricing_plans"("org_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "sales_pricing_fixed_values_org_plan_product_key" ON "sales_pricing_fixed_values" USING btree ("org_id","plan_id","product_id");--> statement-breakpoint
CREATE INDEX "sales_pricing_plans_org_updated_idx" ON "sales_pricing_plans" USING btree ("org_id","updated_at","id");--> statement-breakpoint
CREATE INDEX "sales_pricing_plans_org_active_idx" ON "sales_pricing_plans" USING btree ("org_id","priority") WHERE "sales_pricing_plans"."status" = 'active';
--> statement-breakpoint
SELECT core_enable_tenant_rls('sales_pricing_plans');
--> statement-breakpoint
SELECT core_enable_tenant_rls('sales_pricing_fixed_values');
