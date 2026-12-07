CREATE TABLE "sales_pos_order_ids" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"pos_id" text NOT NULL,
	"client_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "sales_pos_order_ids" ADD CONSTRAINT "sales_pos_order_ids_pos_fk" FOREIGN KEY ("org_id","pos_id") REFERENCES "public"."sales_pos"("org_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "sales_pos_order_ids_org_client_key" ON "sales_pos_order_ids" USING btree ("org_id","pos_id","client_id");--> statement-breakpoint
SELECT core_enable_tenant_rls('sales_pos_order_ids');
