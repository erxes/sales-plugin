CREATE TABLE "sales_loyalty_settlements" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"target_type" text NOT NULL,
	"target_id" text NOT NULL,
	"wallet_id" text NOT NULL,
	"owner_type" text NOT NULL,
	"owner_id" text NOT NULL,
	"direction" text NOT NULL,
	"rule_ref" text DEFAULT '' NOT NULL,
	"points" numeric(18, 4) DEFAULT 0 NOT NULL,
	"amount" bigint DEFAULT 0 NOT NULL,
	"wanted_amount" bigint,
	"wanted_at" timestamp with time zone,
	"error" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX "sales_loyalty_settlements_org_key" ON "sales_loyalty_settlements" USING btree ("org_id","target_type","target_id","wallet_id","owner_type","owner_id","direction","rule_ref");--> statement-breakpoint
CREATE INDEX "sales_loyalty_settlements_org_owner_idx" ON "sales_loyalty_settlements" USING btree ("org_id","owner_type","owner_id","rule_ref");--> statement-breakpoint
CREATE INDEX "sales_loyalty_settlements_org_wanted_idx" ON "sales_loyalty_settlements" USING btree ("org_id","wanted_at") WHERE "sales_loyalty_settlements"."wanted_at" is not null;--> statement-breakpoint
SELECT core_enable_tenant_rls('sales_loyalty_settlements');
