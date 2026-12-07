CREATE TABLE "sales_loyalty_heal_runs" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"run_id" text NOT NULL,
	"beat_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX "sales_loyalty_heal_runs_org_key" ON "sales_loyalty_heal_runs" USING btree ("org_id");--> statement-breakpoint
SELECT core_enable_tenant_rls('sales_loyalty_heal_runs');
