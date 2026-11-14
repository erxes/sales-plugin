CREATE TABLE "sales_ebarimt_product_groups" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"main_product_id" text NOT NULL,
	"sub_product_id" text NOT NULL,
	"order" double precision DEFAULT 0 NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"created_by" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "sales_ebarimt_product_rules" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"title" text NOT NULL,
	"kind" text NOT NULL,
	"product_ids" text[] DEFAULT '{}'::text[] NOT NULL,
	"category_ids" text[] DEFAULT '{}'::text[] NOT NULL,
	"exclude_product_ids" text[] DEFAULT '{}'::text[] NOT NULL,
	"exclude_category_ids" text[] DEFAULT '{}'::text[] NOT NULL,
	"stage_ids" text[] DEFAULT '{}'::text[] NOT NULL,
	"tax_type" text,
	"tax_code" text,
	"tax_percent" double precision,
	"created_by" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "sales_ebarimt_receipts" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"key" text NOT NULL,
	"kind" text NOT NULL,
	"content_type" text NOT NULL,
	"content_id" text NOT NULL,
	"stage_id" text,
	"number" text,
	"status" text DEFAULT 'pending' NOT NULL,
	"type" text,
	"customer_tin" text,
	"customer_name" text,
	"consumer_no" text,
	"total_amount" bigint DEFAULT 0 NOT NULL,
	"total_vat" bigint DEFAULT 0 NOT NULL,
	"total_city_tax" bigint DEFAULT 0 NOT NULL,
	"bill_id" text,
	"bill_date" text,
	"lottery" text,
	"qr_data" text,
	"error" text,
	"request" jsonb,
	"response" jsonb,
	"return_of_id" text,
	"replaces_id" text,
	"inactive_at" timestamp with time zone,
	"created_by" text,
	"created_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "sales_ebarimt_settings" (
	"org_id" text PRIMARY KEY NOT NULL,
	"enabled" boolean DEFAULT true NOT NULL,
	"company_name" text NOT NULL,
	"pos_api_url" text NOT NULL,
	"check_taxpayer_url" text NOT NULL,
	"company_rd" text DEFAULT '' NOT NULL,
	"merchant_tin" text NOT NULL,
	"district_code" text NOT NULL,
	"pos_no" text DEFAULT '' NOT NULL,
	"branch_no" text DEFAULT '' NOT NULL,
	"has_vat" boolean DEFAULT true NOT NULL,
	"vat_percent" double precision DEFAULT 10 NOT NULL,
	"has_city_tax" boolean DEFAULT false NOT NULL,
	"city_tax_percent" double precision DEFAULT 0 NOT NULL,
	"classification_code" text NOT NULL,
	"skip" boolean DEFAULT false NOT NULL,
	"send_email" boolean DEFAULT false NOT NULL,
	"buyer" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"updated_by" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "sales_ebarimt_stage_configs" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"stage_id" text NOT NULL,
	"kind" text NOT NULL,
	"title" text NOT NULL,
	"overrides" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_by" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX "sales_ebarimt_receipts_org_id_key" ON "sales_ebarimt_receipts" USING btree ("org_id","id");--> statement-breakpoint
ALTER TABLE "sales_ebarimt_receipts" ADD CONSTRAINT "sales_ebarimt_receipts_return_of_fk" FOREIGN KEY ("org_id","return_of_id") REFERENCES "public"."sales_ebarimt_receipts"("org_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sales_ebarimt_receipts" ADD CONSTRAINT "sales_ebarimt_receipts_replaces_fk" FOREIGN KEY ("org_id","replaces_id") REFERENCES "public"."sales_ebarimt_receipts"("org_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sales_ebarimt_stage_configs" ADD CONSTRAINT "sales_ebarimt_stage_configs_stage_fk" FOREIGN KEY ("org_id","stage_id") REFERENCES "public"."sales_stages"("org_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "sales_ebarimt_product_groups_org_main_key" ON "sales_ebarimt_product_groups" USING btree ("org_id","main_product_id");--> statement-breakpoint
CREATE INDEX "sales_ebarimt_product_rules_org_kind_idx" ON "sales_ebarimt_product_rules" USING btree ("org_id","kind");--> statement-breakpoint
CREATE UNIQUE INDEX "sales_ebarimt_receipts_org_key_key" ON "sales_ebarimt_receipts" USING btree ("org_id","key");--> statement-breakpoint
CREATE INDEX "sales_ebarimt_receipts_org_content_idx" ON "sales_ebarimt_receipts" USING btree ("org_id","content_type","content_id");--> statement-breakpoint
CREATE INDEX "sales_ebarimt_receipts_org_created_idx" ON "sales_ebarimt_receipts" USING btree ("org_id","created_at" DESC NULLS LAST,"id");--> statement-breakpoint
CREATE INDEX "sales_ebarimt_receipts_org_bill_idx" ON "sales_ebarimt_receipts" USING btree ("org_id","bill_id") WHERE "sales_ebarimt_receipts"."bill_id" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "sales_ebarimt_stage_configs_org_stage_key" ON "sales_ebarimt_stage_configs" USING btree ("org_id","stage_id");--> statement-breakpoint
SELECT core_enable_tenant_rls('sales_ebarimt_settings');
--> statement-breakpoint
SELECT core_enable_tenant_rls('sales_ebarimt_stage_configs');
--> statement-breakpoint
SELECT core_enable_tenant_rls('sales_ebarimt_product_rules');
--> statement-breakpoint
SELECT core_enable_tenant_rls('sales_ebarimt_product_groups');
--> statement-breakpoint
SELECT core_enable_tenant_rls('sales_ebarimt_receipts');
