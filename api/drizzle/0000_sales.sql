CREATE TABLE "sales_checklist_items" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"checklist_id" text NOT NULL,
	"content" text NOT NULL,
	"checked" boolean DEFAULT false NOT NULL,
	"order" double precision DEFAULT 0 NOT NULL,
	"created_by" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "sales_checklists" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"deal_id" text NOT NULL,
	"title" text NOT NULL,
	"order" double precision DEFAULT 0 NOT NULL,
	"created_by" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "sales_deal_lines" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"deal_id" text NOT NULL,
	"product_id" text,
	"name" text NOT NULL,
	"unit" text,
	"quantity" double precision NOT NULL,
	"unit_price" bigint NOT NULL,
	"discount_percent" double precision DEFAULT 0 NOT NULL,
	"discount" bigint DEFAULT 0 NOT NULL,
	"tax_percent" double precision DEFAULT 0 NOT NULL,
	"tax" bigint DEFAULT 0 NOT NULL,
	"vat_applied" boolean DEFAULT false NOT NULL,
	"amount" bigint NOT NULL,
	"used" boolean DEFAULT true NOT NULL,
	"assigned_user_id" text,
	"start_date" timestamp with time zone,
	"end_date" timestamp with time zone,
	"order" double precision DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "sales_deals" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"stage_id" text NOT NULL,
	"initial_stage_id" text NOT NULL,
	"parent_id" text,
	"number" text,
	"name" text NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"order" double precision DEFAULT 0 NOT NULL,
	"priority" text,
	"start_date" timestamp with time zone,
	"close_date" timestamp with time zone,
	"stage_changed_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	"reminder_minutes" integer,
	"is_complete" boolean DEFAULT false NOT NULL,
	"assigned_user_ids" text[] DEFAULT '{}'::text[] NOT NULL,
	"watcher_ids" text[] DEFAULT '{}'::text[] NOT NULL,
	"label_ids" text[] DEFAULT '{}'::text[] NOT NULL,
	"customer_id" text,
	"company_id" text,
	"file_ids" text[] DEFAULT '{}'::text[] NOT NULL,
	"broker_type" text,
	"broker_id" text,
	"score" double precision,
	"properties" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"payments" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"total_amount" bigint DEFAULT 0 NOT NULL,
	"unused_amount" bigint DEFAULT 0 NOT NULL,
	"currency" text NOT NULL,
	"time_track" jsonb,
	"relations" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"archived_at" timestamp with time zone,
	"created_by" text NOT NULL,
	"updated_by" text,
	"created_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "sales_boards" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"name" text NOT NULL,
	"order" integer DEFAULT 0 NOT NULL,
	"archived_at" timestamp with time zone,
	"created_by" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "sales_labels" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"pipeline_id" text NOT NULL,
	"name" text NOT NULL,
	"color" text NOT NULL,
	"created_by" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "sales_pipelines" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"board_id" text NOT NULL,
	"name" text NOT NULL,
	"order" integer DEFAULT 0 NOT NULL,
	"visibility" text DEFAULT 'public' NOT NULL,
	"member_ids" text[] DEFAULT '{}'::text[] NOT NULL,
	"watcher_ids" text[] DEFAULT '{}'::text[] NOT NULL,
	"bg_color" text,
	"only_own_deals" boolean DEFAULT false NOT NULL,
	"see_all_user_ids" text[] DEFAULT '{}'::text[] NOT NULL,
	"number_format" text,
	"number_size" integer DEFAULT 0 NOT NULL,
	"last_number" integer DEFAULT 0 NOT NULL,
	"product_category_ids" text[] DEFAULT '{}'::text[] NOT NULL,
	"exclude_category_ids" text[] DEFAULT '{}'::text[] NOT NULL,
	"product_ids" text[] DEFAULT '{}'::text[] NOT NULL,
	"exclude_product_ids" text[] DEFAULT '{}'::text[] NOT NULL,
	"payment_types" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"archived_at" timestamp with time zone,
	"created_by" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "sales_stages" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"pipeline_id" text NOT NULL,
	"name" text NOT NULL,
	"order" integer DEFAULT 0 NOT NULL,
	"probability" text DEFAULT '10' NOT NULL,
	"visibility" text DEFAULT 'public' NOT NULL,
	"member_ids" text[] DEFAULT '{}'::text[] NOT NULL,
	"can_move_member_ids" text[] DEFAULT '{}'::text[] NOT NULL,
	"can_edit_member_ids" text[] DEFAULT '{}'::text[] NOT NULL,
	"code" text,
	"age" integer,
	"default_tick" boolean DEFAULT false NOT NULL,
	"archived_at" timestamp with time zone,
	"created_by" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX "sales_checklists_org_id_key" ON "sales_checklists" USING btree ("org_id","id");
--> statement-breakpoint
CREATE UNIQUE INDEX "sales_deals_org_id_key" ON "sales_deals" USING btree ("org_id","id");
--> statement-breakpoint
CREATE UNIQUE INDEX "sales_boards_org_id_key" ON "sales_boards" USING btree ("org_id","id");
--> statement-breakpoint
CREATE UNIQUE INDEX "sales_pipelines_org_id_key" ON "sales_pipelines" USING btree ("org_id","id");
--> statement-breakpoint
CREATE UNIQUE INDEX "sales_stages_org_id_key" ON "sales_stages" USING btree ("org_id","id");
--> statement-breakpoint
ALTER TABLE "sales_checklist_items" ADD CONSTRAINT "sales_checklist_items_checklist_fk" FOREIGN KEY ("org_id","checklist_id") REFERENCES "public"."sales_checklists"("org_id","id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "sales_checklists" ADD CONSTRAINT "sales_checklists_deal_fk" FOREIGN KEY ("org_id","deal_id") REFERENCES "public"."sales_deals"("org_id","id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "sales_deal_lines" ADD CONSTRAINT "sales_deal_lines_deal_fk" FOREIGN KEY ("org_id","deal_id") REFERENCES "public"."sales_deals"("org_id","id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "sales_deals" ADD CONSTRAINT "sales_deals_stage_fk" FOREIGN KEY ("org_id","stage_id") REFERENCES "public"."sales_stages"("org_id","id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "sales_labels" ADD CONSTRAINT "sales_labels_pipeline_fk" FOREIGN KEY ("org_id","pipeline_id") REFERENCES "public"."sales_pipelines"("org_id","id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "sales_pipelines" ADD CONSTRAINT "sales_pipelines_board_fk" FOREIGN KEY ("org_id","board_id") REFERENCES "public"."sales_boards"("org_id","id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "sales_stages" ADD CONSTRAINT "sales_stages_pipeline_fk" FOREIGN KEY ("org_id","pipeline_id") REFERENCES "public"."sales_pipelines"("org_id","id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
CREATE INDEX "sales_checklist_items_org_list_idx" ON "sales_checklist_items" USING btree ("org_id","checklist_id","order");
--> statement-breakpoint
CREATE INDEX "sales_checklists_org_deal_idx" ON "sales_checklists" USING btree ("org_id","deal_id","order");
--> statement-breakpoint
CREATE INDEX "sales_deal_lines_org_deal_idx" ON "sales_deal_lines" USING btree ("org_id","deal_id","order");
--> statement-breakpoint
CREATE INDEX "sales_deal_lines_org_product_idx" ON "sales_deal_lines" USING btree ("org_id","product_id");
--> statement-breakpoint
CREATE INDEX "sales_deals_org_stage_idx" ON "sales_deals" USING btree ("org_id","stage_id","order");
--> statement-breakpoint
CREATE INDEX "sales_deals_org_customer_idx" ON "sales_deals" USING btree ("org_id","customer_id");
--> statement-breakpoint
CREATE INDEX "sales_deals_org_company_idx" ON "sales_deals" USING btree ("org_id","company_id");
--> statement-breakpoint
CREATE INDEX "sales_deals_org_close_idx" ON "sales_deals" USING btree ("org_id","close_date");
--> statement-breakpoint
CREATE INDEX "sales_deals_org_assigned_idx" ON "sales_deals" USING gin ("assigned_user_ids");
--> statement-breakpoint
CREATE UNIQUE INDEX "sales_deals_org_number_key" ON "sales_deals" USING btree ("org_id","number") WHERE "sales_deals"."number" is not null;
--> statement-breakpoint
CREATE INDEX "sales_boards_org_order_idx" ON "sales_boards" USING btree ("org_id","order");
--> statement-breakpoint
CREATE UNIQUE INDEX "sales_labels_org_pipeline_name_key" ON "sales_labels" USING btree ("org_id","pipeline_id",lower("name"),"color");
--> statement-breakpoint
CREATE INDEX "sales_pipelines_org_board_idx" ON "sales_pipelines" USING btree ("org_id","board_id","order");
--> statement-breakpoint
CREATE INDEX "sales_stages_org_pipeline_idx" ON "sales_stages" USING btree ("org_id","pipeline_id","order");
--> statement-breakpoint
CREATE UNIQUE INDEX "sales_stages_org_code_key" ON "sales_stages" USING btree ("org_id","pipeline_id","code") WHERE "sales_stages"."code" is not null;
--> statement-breakpoint
SELECT core_enable_tenant_rls('sales_boards');
--> statement-breakpoint
SELECT core_enable_tenant_rls('sales_pipelines');
--> statement-breakpoint
SELECT core_enable_tenant_rls('sales_stages');
--> statement-breakpoint
SELECT core_enable_tenant_rls('sales_labels');
--> statement-breakpoint
SELECT core_enable_tenant_rls('sales_deals');
--> statement-breakpoint
SELECT core_enable_tenant_rls('sales_deal_lines');
--> statement-breakpoint
SELECT core_enable_tenant_rls('sales_checklists');
--> statement-breakpoint
SELECT core_enable_tenant_rls('sales_checklist_items');
