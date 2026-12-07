CREATE TABLE "sales_loyalty_tier_sets" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"target_type" text NOT NULL,
	"target_id" text NOT NULL,
	"wallet_id" text NOT NULL,
	"owner_type" text NOT NULL,
	"owner_id" text NOT NULL,
	"tier" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX "sales_loyalty_tier_sets_org_key" ON "sales_loyalty_tier_sets" USING btree ("org_id","target_type","target_id","wallet_id","owner_type","owner_id");--> statement-breakpoint
CREATE INDEX "sales_loyalty_tier_sets_org_owner_idx" ON "sales_loyalty_tier_sets" USING btree ("org_id","owner_type","owner_id");--> statement-breakpoint
SELECT core_enable_tenant_rls('sales_loyalty_tier_sets');
