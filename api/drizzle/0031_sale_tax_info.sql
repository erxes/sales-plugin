ALTER TABLE "sales_deal_lines" ADD COLUMN "tax_info" jsonb;--> statement-breakpoint
ALTER TABLE "sales_deals" ADD COLUMN "tax_info" jsonb;--> statement-breakpoint
ALTER TABLE "sales_pos_order_lines" ADD COLUMN "tax_info" jsonb;--> statement-breakpoint
ALTER TABLE "sales_pos_orders" ADD COLUMN "tax_info" jsonb;