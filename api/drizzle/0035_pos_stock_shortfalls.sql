CREATE TABLE "sales_pos_stock_shortfalls" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"pos_id" text NOT NULL,
	"order_id" text NOT NULL,
	"product_id" text NOT NULL,
	"name" text NOT NULL,
	"branch_id" text,
	"department_id" text,
	"short" numeric(18, 4) NOT NULL,
	"created_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	"dismissed_at" timestamp with time zone,
	"dismissed_by" text
);
--> statement-breakpoint
ALTER TABLE "sales_pos_stock_shortfalls" ADD CONSTRAINT "sales_pos_stock_shortfalls_pos_fk" FOREIGN KEY ("org_id","pos_id") REFERENCES "public"."sales_pos"("org_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sales_pos_stock_shortfalls" ADD CONSTRAINT "sales_pos_stock_shortfalls_order_fk" FOREIGN KEY ("org_id","order_id") REFERENCES "public"."sales_pos_orders"("org_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "sales_pos_stock_shortfalls_order_product_key" ON "sales_pos_stock_shortfalls" USING btree ("org_id","order_id","product_id");--> statement-breakpoint
CREATE INDEX "sales_pos_stock_shortfalls_org_pos_idx" ON "sales_pos_stock_shortfalls" USING btree ("org_id","pos_id","created_at");--> statement-breakpoint
SELECT core_enable_tenant_rls('sales_pos_stock_shortfalls');
