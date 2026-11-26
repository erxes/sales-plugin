CREATE TABLE "sales_papa_deliveries" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"order_id" text NOT NULL,
	"pos_id" text NOT NULL,
	"status" text NOT NULL,
	"quote_id" text,
	"quote_expires_at" timestamp with time zone,
	"price" bigint,
	"distance" text,
	"duration" integer,
	"to_address" text,
	"to_latitude" double precision,
	"to_longitude" double precision,
	"size" text,
	"papa_order_id" text,
	"code" text,
	"pincode" text,
	"end_pincode" text,
	"cargo_id" text,
	"shipping_id" text,
	"is_paid" boolean DEFAULT false NOT NULL,
	"unpaid_amount" bigint,
	"has_photo_proof" boolean DEFAULT false NOT NULL,
	"driver_name" text,
	"driver_phone" text,
	"driver_latitude" double precision,
	"driver_longitude" double precision,
	"driver_heading" double precision,
	"car_type" text,
	"car_plate" text,
	"car_types" text[] DEFAULT '{}'::text[] NOT NULL,
	"receiver_name" text,
	"receiver_phone" text,
	"note" text,
	"create_uncertain" boolean DEFAULT false NOT NULL,
	"error" text,
	"sent_by" text,
	"sent_at" timestamp with time zone,
	"delivered_at" timestamp with time zone,
	"closed_at" timestamp with time zone,
	"cancel_reason" text,
	"cancelled_by" text,
	"deal_step" text,
	"deal_papa_order_id" text,
	"deal_error" text,
	"auto_send" text,
	"auto_send_missing" text[],
	"checked_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "sales_papa_settings" (
	"org_id" text PRIMARY KEY NOT NULL,
	"environment" text DEFAULT 'test' NOT NULL,
	"client_id" text NOT NULL,
	"client_secret" text NOT NULL,
	"staff_id" text NOT NULL,
	"access_token" text,
	"token_expires_at" timestamp with time zone,
	"updated_by" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "sales_papa_deliveries" ADD CONSTRAINT "sales_papa_deliveries_order_fk" FOREIGN KEY ("org_id","order_id") REFERENCES "public"."sales_pos_orders"("org_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "sales_papa_deliveries_org_order_key" ON "sales_papa_deliveries" USING btree ("org_id","order_id");--> statement-breakpoint
CREATE INDEX "sales_papa_deliveries_org_status_idx" ON "sales_papa_deliveries" USING btree ("org_id","status");--> statement-breakpoint
CREATE INDEX "sales_papa_deliveries_org_sent_idx" ON "sales_papa_deliveries" USING btree ("org_id","sent_at");--> statement-breakpoint
SELECT core_enable_tenant_rls('sales_papa_settings');
--> statement-breakpoint
SELECT core_enable_tenant_rls('sales_papa_deliveries');
