CREATE TABLE "sales_deal_invoices" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"deal_id" text NOT NULL,
	"payment_type" text NOT NULL,
	"amount" bigint NOT NULL,
	"currency" text NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"paid_amount" bigint DEFAULT 0 NOT NULL,
	"refunded_amount" bigint DEFAULT 0 NOT NULL,
	"created_by" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "sales_deal_lines" ADD COLUMN "currency" text;--> statement-breakpoint
ALTER TABLE "sales_deal_lines" ADD COLUMN "manual_discount" bigint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "sales_deal_lines" ADD COLUMN "coupon_discount" bigint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "sales_deals" ADD COLUMN "foreign_payments" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
-- Forced RLS hides every row from the migration role; lift it for the backfill only.
ALTER TABLE "sales_deal_lines" NO FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "sales_deals" NO FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "sales_loyalty_coupon_uses" NO FORCE ROW LEVEL SECURITY;--> statement-breakpoint
-- Every line so far is in its deal's currency.
UPDATE "sales_deal_lines" AS l SET "currency" = d."currency"
FROM "sales_deals" AS d
WHERE d."org_id" = l."org_id" AND d."id" = l."deal_id";--> statement-breakpoint
-- The percent a deal's coupon added to a line becomes the line's coupon discount, apart from the member's own.
UPDATE "sales_deal_lines" AS l SET
  "coupon_discount" = round(round(l."quantity" * l."unit_price") * (u."line_discounts" ->> l."id")::double precision / 100),
  "discount_percent" = greatest(0, l."discount_percent" - (u."line_discounts" ->> l."id")::double precision)
FROM "sales_loyalty_coupon_uses" AS u
WHERE u."org_id" = l."org_id" AND u."target_type" = 'deal' AND u."target_id" = l."deal_id"
  AND u."line_discounts" ? l."id";--> statement-breakpoint
-- What is left of the discount after the plans' and the coupon's is the member's own.
UPDATE "sales_deal_lines" SET "manual_discount" = greatest(0, "discount" - "pricing_discount" - "coupon_discount");--> statement-breakpoint
ALTER TABLE "sales_deal_lines" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "sales_deals" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "sales_loyalty_coupon_uses" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "sales_deal_lines" ALTER COLUMN "currency" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "sales_deal_invoices" ADD CONSTRAINT "sales_deal_invoices_deal_fk" FOREIGN KEY ("org_id","deal_id") REFERENCES "public"."sales_deals"("org_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "sales_deal_invoices_org_deal_idx" ON "sales_deal_invoices" USING btree ("org_id","deal_id","created_at");--> statement-breakpoint
ALTER TABLE "sales_loyalty_coupon_uses" DROP COLUMN "line_discounts";--> statement-breakpoint
SELECT core_enable_tenant_rls('sales_deal_invoices');
