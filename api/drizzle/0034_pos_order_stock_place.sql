ALTER TABLE "sales_pos_orders" ADD COLUMN "stock_branch_id" text;--> statement-breakpoint
ALTER TABLE "sales_pos_orders" ADD COLUMN "stock_department_id" text;--> statement-breakpoint
-- Orders whose goods went to core so far moved them at their branch and department. Every
-- organisation's rows, so row-level security steps aside for the update.
ALTER TABLE "sales_pos_orders" NO FORCE ROW LEVEL SECURITY;--> statement-breakpoint
UPDATE "sales_pos_orders" SET "stock_branch_id" = "branch_id", "stock_department_id" = "department_id"
 WHERE "stock_moved_at" IS NOT NULL;--> statement-breakpoint
ALTER TABLE "sales_pos_orders" FORCE ROW LEVEL SECURITY;
