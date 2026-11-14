CREATE TABLE "sales_pos" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"name" text NOT NULL,
	"description" text,
	"is_online" boolean DEFAULT false NOT NULL,
	"order_password" text,
	"pdomain" text,
	"admin_ids" text[] DEFAULT '{}'::text[] NOT NULL,
	"cashier_ids" text[] DEFAULT '{}'::text[] NOT NULL,
	"product_details" text[] DEFAULT '{}'::text[] NOT NULL,
	"payment_types" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"service_charge_percent" double precision DEFAULT 0 NOT NULL,
	"service_charge_product_id" text,
	"begin_number" text,
	"max_skip_number" integer,
	"allow_types" text[] DEFAULT '{}'::text[] NOT NULL,
	"category_products" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"initial_category_ids" text[] DEFAULT '{}'::text[] NOT NULL,
	"kiosk_exclude_category_ids" text[] DEFAULT '{}'::text[] NOT NULL,
	"kiosk_exclude_product_ids" text[] DEFAULT '{}'::text[] NOT NULL,
	"show_remainder" boolean DEFAULT false NOT NULL,
	"check_remainder" boolean DEFAULT false NOT NULL,
	"check_exclude_category_ids" text[] DEFAULT '{}'::text[] NOT NULL,
	"save_remainder" boolean DEFAULT false NOT NULL,
	"ban_fractions" boolean DEFAULT false NOT NULL,
	"waiting_screen" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"kiosk_machine" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"kitchen_screen" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"ui_options" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"delivery_config" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"cards_config" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"permission_config" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"customer_create_config" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"last_synced_at" timestamp with time zone,
	"created_by" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "sales_pos_covers" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"pos_id" text NOT NULL,
	"client_id" text NOT NULL,
	"status" text DEFAULT 'new' NOT NULL,
	"begin_at" timestamp with time zone,
	"end_at" timestamp with time zone,
	"description" text,
	"user_id" text,
	"details" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"note" text,
	"updated_by" text,
	"created_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "sales_pos_order_lines" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"order_id" text NOT NULL,
	"product_id" text NOT NULL,
	"name" text NOT NULL,
	"quantity" double precision NOT NULL,
	"unit_price" bigint NOT NULL,
	"discount_percent" double precision DEFAULT 0 NOT NULL,
	"discount" bigint DEFAULT 0 NOT NULL,
	"amount" bigint NOT NULL,
	"is_package" boolean DEFAULT false NOT NULL,
	"is_take" boolean DEFAULT false NOT NULL,
	"description" text,
	"order" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "sales_pos_orders" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"pos_id" text NOT NULL,
	"client_id" text NOT NULL,
	"number" text NOT NULL,
	"status" text DEFAULT 'new' NOT NULL,
	"type" text DEFAULT 'take' NOT NULL,
	"origin" text,
	"description" text,
	"user_id" text,
	"buyer_type" text,
	"buyer_id" text,
	"slot_code" text,
	"is_pre" boolean DEFAULT false NOT NULL,
	"total_amount" bigint DEFAULT 0 NOT NULL,
	"cash_amount" bigint DEFAULT 0 NOT NULL,
	"mobile_amount" bigint DEFAULT 0 NOT NULL,
	"paid_amounts" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"currency" text NOT NULL,
	"paid_at" timestamp with time zone,
	"due_at" timestamp with time zone,
	"return_info" jsonb,
	"delivery_info" jsonb,
	"deal_id" text,
	"created_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "sales_pos_slots" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"pos_id" text NOT NULL,
	"code" text NOT NULL,
	"name" text,
	"option" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "sales_pos_tokens" (
	"token_hash" text PRIMARY KEY NOT NULL,
	"pos_org_id" text NOT NULL,
	"pos_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "sales_product_groups" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"pos_id" text NOT NULL,
	"name" text NOT NULL,
	"description" text,
	"category_ids" text[] DEFAULT '{}'::text[] NOT NULL,
	"excluded_category_ids" text[] DEFAULT '{}'::text[] NOT NULL,
	"product_ids" text[] DEFAULT '{}'::text[] NOT NULL,
	"excluded_product_ids" text[] DEFAULT '{}'::text[] NOT NULL,
	"order" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX "sales_pos_org_id_key" ON "sales_pos" USING btree ("org_id","id");--> statement-breakpoint
CREATE UNIQUE INDEX "sales_pos_orders_org_id_key" ON "sales_pos_orders" USING btree ("org_id","id");--> statement-breakpoint
ALTER TABLE "sales_pos_covers" ADD CONSTRAINT "sales_pos_covers_pos_fk" FOREIGN KEY ("org_id","pos_id") REFERENCES "public"."sales_pos"("org_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sales_pos_order_lines" ADD CONSTRAINT "sales_pos_order_lines_order_fk" FOREIGN KEY ("org_id","order_id") REFERENCES "public"."sales_pos_orders"("org_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sales_pos_orders" ADD CONSTRAINT "sales_pos_orders_pos_fk" FOREIGN KEY ("org_id","pos_id") REFERENCES "public"."sales_pos"("org_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sales_pos_slots" ADD CONSTRAINT "sales_pos_slots_pos_fk" FOREIGN KEY ("org_id","pos_id") REFERENCES "public"."sales_pos"("org_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sales_pos_tokens" ADD CONSTRAINT "sales_pos_tokens_pos_fk" FOREIGN KEY ("pos_org_id","pos_id") REFERENCES "public"."sales_pos"("org_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sales_product_groups" ADD CONSTRAINT "sales_product_groups_pos_fk" FOREIGN KEY ("org_id","pos_id") REFERENCES "public"."sales_pos"("org_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "sales_pos_org_name_idx" ON "sales_pos" USING btree ("org_id","name");--> statement-breakpoint
CREATE UNIQUE INDEX "sales_pos_covers_org_client_key" ON "sales_pos_covers" USING btree ("org_id","pos_id","client_id");--> statement-breakpoint
CREATE INDEX "sales_pos_covers_org_end_idx" ON "sales_pos_covers" USING btree ("org_id","end_at");--> statement-breakpoint
CREATE INDEX "sales_pos_order_lines_org_order_idx" ON "sales_pos_order_lines" USING btree ("org_id","order_id","order");--> statement-breakpoint
CREATE INDEX "sales_pos_order_lines_org_product_idx" ON "sales_pos_order_lines" USING btree ("org_id","product_id");--> statement-breakpoint
CREATE UNIQUE INDEX "sales_pos_orders_org_client_key" ON "sales_pos_orders" USING btree ("org_id","pos_id","client_id");--> statement-breakpoint
CREATE INDEX "sales_pos_orders_org_pos_created_idx" ON "sales_pos_orders" USING btree ("org_id","pos_id","created_at");--> statement-breakpoint
CREATE INDEX "sales_pos_orders_org_created_idx" ON "sales_pos_orders" USING btree ("org_id","created_at");--> statement-breakpoint
CREATE INDEX "sales_pos_orders_org_paid_idx" ON "sales_pos_orders" USING btree ("org_id","paid_at");--> statement-breakpoint
CREATE INDEX "sales_pos_orders_org_buyer_idx" ON "sales_pos_orders" USING btree ("org_id","buyer_id");--> statement-breakpoint
CREATE INDEX "sales_pos_orders_org_number_idx" ON "sales_pos_orders" USING btree ("org_id","number");--> statement-breakpoint
CREATE UNIQUE INDEX "sales_pos_slots_org_code_key" ON "sales_pos_slots" USING btree ("org_id","pos_id","code");--> statement-breakpoint
CREATE UNIQUE INDEX "sales_pos_tokens_pos_key" ON "sales_pos_tokens" USING btree ("pos_org_id","pos_id");--> statement-breakpoint
CREATE INDEX "sales_product_groups_org_pos_idx" ON "sales_product_groups" USING btree ("org_id","pos_id","order");--> statement-breakpoint
SELECT core_enable_tenant_rls('sales_pos');--> statement-breakpoint
SELECT core_enable_tenant_rls('sales_product_groups');--> statement-breakpoint
SELECT core_enable_tenant_rls('sales_pos_slots');--> statement-breakpoint
SELECT core_enable_tenant_rls('sales_pos_orders');--> statement-breakpoint
SELECT core_enable_tenant_rls('sales_pos_order_lines');--> statement-breakpoint
SELECT core_enable_tenant_rls('sales_pos_covers');
