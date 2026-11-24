ALTER TABLE "sales_ebarimt_settings" ALTER COLUMN "company_name" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "sales_ebarimt_settings" ALTER COLUMN "pos_api_url" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "sales_ebarimt_settings" ALTER COLUMN "merchant_tin" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "sales_ebarimt_settings" ALTER COLUMN "district_code" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "sales_ebarimt_settings" ALTER COLUMN "classification_code" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "sales_ebarimt_receipts" ADD COLUMN "ebarimt_id" text;--> statement-breakpoint
ALTER TABLE "sales_pipelines" ADD COLUMN "payment_gateway_ids" text[] DEFAULT '{}'::text[] NOT NULL;--> statement-breakpoint
ALTER TABLE "sales_pipelines" ADD COLUMN "ebarimt_id" text;--> statement-breakpoint
ALTER TABLE "sales_pos" ADD COLUMN "payment_gateway_ids" text[] DEFAULT '{}'::text[] NOT NULL;--> statement-breakpoint
ALTER TABLE "sales_pos" ADD COLUMN "ebarimt_id" text;