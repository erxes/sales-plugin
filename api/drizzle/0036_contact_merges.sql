CREATE TABLE "sales_contact_merges" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"contact_type" text NOT NULL,
	"merged_id" text NOT NULL,
	"kept_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX "sales_contact_merges_org_merged_key" ON "sales_contact_merges" USING btree ("org_id","contact_type","merged_id");--> statement-breakpoint
CREATE INDEX "sales_contact_merges_org_kept_idx" ON "sales_contact_merges" USING btree ("org_id","contact_type","kept_id");--> statement-breakpoint
SELECT core_enable_tenant_rls('sales_contact_merges');
