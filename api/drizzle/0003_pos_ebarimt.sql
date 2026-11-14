ALTER TABLE "sales_pos" ADD COLUMN "issue_ebarimt" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "sales_pos_orders" ADD COLUMN "bill_to" jsonb;