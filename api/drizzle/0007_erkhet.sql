CREATE TABLE "sales_erkhet_pos_configs" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"pos_id" text NOT NULL,
	"enabled" boolean DEFAULT true NOT NULL,
	"user_email" text,
	"default_pay" text,
	"pay_fields" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"account" text DEFAULT '' NOT NULL,
	"location" text DEFAULT '' NOT NULL,
	"has_vat" boolean,
	"has_city_tax" boolean,
	"rule_ids" text[] DEFAULT '{}'::text[] NOT NULL,
	"created_by" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "sales_erkhet_settings" (
	"org_id" text PRIMARY KEY NOT NULL,
	"enabled" boolean DEFAULT true NOT NULL,
	"url" text NOT NULL,
	"api_key" text NOT NULL,
	"api_secret" text NOT NULL,
	"api_token" text NOT NULL,
	"user_email" text NOT NULL,
	"default_pay" text DEFAULT 'debtAmount' NOT NULL,
	"has_vat" boolean DEFAULT false NOT NULL,
	"has_city_tax" boolean DEFAULT false NOT NULL,
	"cost_account" text DEFAULT '' NOT NULL,
	"sale_account" text DEFAULT '' NOT NULL,
	"product_category_code" text DEFAULT '' NOT NULL,
	"default_customer" text DEFAULT '' NOT NULL,
	"updated_by" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "sales_erkhet_stage_configs" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"stage_id" text NOT NULL,
	"kind" text NOT NULL,
	"title" text NOT NULL,
	"user_email" text,
	"default_pay" text,
	"pay_fields" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"date_kind" text DEFAULT 'now' NOT NULL,
	"return_kind" text DEFAULT 'note' NOT NULL,
	"has_vat" boolean,
	"has_city_tax" boolean,
	"rule_ids" text[] DEFAULT '{}'::text[] NOT NULL,
	"move_rules" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"response_field" text,
	"created_by" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "sales_erkhet_sync_logs" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"key" text NOT NULL,
	"content_type" text NOT NULL,
	"content_id" text NOT NULL,
	"action" text NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"stage_id" text,
	"request" jsonb,
	"response" jsonb,
	"error" text,
	"sent_at" timestamp with time zone,
	"created_by" text,
	"created_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "sales_erkhet_pos_configs" ADD CONSTRAINT "sales_erkhet_pos_configs_pos_fk" FOREIGN KEY ("org_id","pos_id") REFERENCES "public"."sales_pos"("org_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sales_erkhet_stage_configs" ADD CONSTRAINT "sales_erkhet_stage_configs_stage_fk" FOREIGN KEY ("org_id","stage_id") REFERENCES "public"."sales_stages"("org_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "sales_erkhet_pos_configs_org_pos_key" ON "sales_erkhet_pos_configs" USING btree ("org_id","pos_id");--> statement-breakpoint
CREATE UNIQUE INDEX "sales_erkhet_stage_configs_org_stage_key" ON "sales_erkhet_stage_configs" USING btree ("org_id","stage_id");--> statement-breakpoint
CREATE UNIQUE INDEX "sales_erkhet_sync_logs_org_key_key" ON "sales_erkhet_sync_logs" USING btree ("org_id","key");--> statement-breakpoint
CREATE INDEX "sales_erkhet_sync_logs_org_created_idx" ON "sales_erkhet_sync_logs" USING btree ("org_id","created_at" DESC NULLS LAST,"id");--> statement-breakpoint
CREATE INDEX "sales_erkhet_sync_logs_org_content_idx" ON "sales_erkhet_sync_logs" USING btree ("org_id","content_type","content_id");
--> statement-breakpoint
SELECT core_enable_tenant_rls('sales_erkhet_settings');--> statement-breakpoint
SELECT core_enable_tenant_rls('sales_erkhet_stage_configs');--> statement-breakpoint
SELECT core_enable_tenant_rls('sales_erkhet_pos_configs');--> statement-breakpoint
SELECT core_enable_tenant_rls('sales_erkhet_sync_logs');
