CREATE TABLE "sales_deal_rates" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"deal_id" text NOT NULL,
	"currency" text NOT NULL,
	"rate" double precision NOT NULL,
	"rate_date" date NOT NULL,
	"base_currency" text NOT NULL,
	"created_by" text NOT NULL,
	"updated_by" text,
	"created_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "sales_deal_lines" ADD COLUMN "base_amount" bigint;--> statement-breakpoint
ALTER TABLE "sales_deal_rates" ADD CONSTRAINT "sales_deal_rates_deal_fk" FOREIGN KEY ("org_id","deal_id") REFERENCES "public"."sales_deals"("org_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "sales_deal_rates_org_deal_currency_key" ON "sales_deal_rates" USING btree ("org_id","deal_id","currency");--> statement-breakpoint
SELECT core_enable_tenant_rls('sales_deal_rates');
--> statement-breakpoint
-- A line in its deal's currency is worth its own amount there. The plugin's role owns both
-- tables, so lifting their forced row level security lets this one statement reach every
-- organisation's lines; the migration's transaction forces it again before anyone can read them.
ALTER TABLE "sales_deal_lines" NO FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "sales_deals" NO FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
UPDATE "sales_deal_lines" AS "line" SET "base_amount" = "line"."amount"
FROM "sales_deals" AS "deal"
WHERE "deal"."org_id" = "line"."org_id" AND "deal"."id" = "line"."deal_id"
  AND "line"."currency" = "deal"."currency";
--> statement-breakpoint
ALTER TABLE "sales_deals" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "sales_deal_lines" FORCE ROW LEVEL SECURITY;
