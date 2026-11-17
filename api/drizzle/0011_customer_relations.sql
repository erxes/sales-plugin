-- Customers' deals and POS orders, as core's customer filter reads them (the
-- manifest's `relations`, src/relations.ts): "deals ≥ 2 where status is Won",
-- "POS orders: total over 500,000", "last order more than 60 days ago". One row
-- per related record; `record_id` is the core customer. They read as their
-- owner, this plugin's role, so the tables' row level security keeps each to
-- the organisation core is filtering. Choices read as the filter shows them
-- ("Won", "Take away"); money is in the smallest unit; `products` holds core
-- product ids.

CREATE VIEW "sales_customer_deals" AS
SELECT
  d."org_id",
  d."customer_id" AS "record_id",
  d."total_amount" AS "amount",
  CASE s."probability" WHEN 'won' THEN 'Won' WHEN 'lost' THEN 'Lost' ELSE 'Open' END AS "status",
  p."name" AS "pipeline",
  s."name" AS "stage",
  CASE d."priority"
    WHEN 'critical' THEN 'Critical'
    WHEN 'high' THEN 'High'
    WHEN 'normal' THEN 'Normal'
    WHEN 'low' THEN 'Low'
  END AS "priority",
  d."assigned_user_ids" AS "assigned",
  ARRAY(
    SELECT DISTINCT l."product_id" FROM "sales_deal_lines" l
    WHERE l."org_id" = d."org_id" AND l."deal_id" = d."id" AND l."product_id" IS NOT NULL
  ) AS "products",
  d."created_at",
  d."close_date" AS "closes_at"
FROM "sales_deals" d
JOIN "sales_stages" s ON s."org_id" = d."org_id" AND s."id" = d."stage_id"
JOIN "sales_pipelines" p ON p."org_id" = s."org_id" AND p."id" = s."pipeline_id"
WHERE d."customer_id" IS NOT NULL AND d."archived_at" IS NULL;
--> statement-breakpoint
CREATE VIEW "sales_customer_pos_orders" AS
SELECT
  o."org_id",
  o."buyer_id" AS "record_id",
  o."total_amount" AS "total",
  CASE o."status"
    WHEN 'new' THEN 'New'
    WHEN 'doing' THEN 'Doing'
    WHEN 'reDoing' THEN 'Redoing'
    WHEN 'done' THEN 'Done'
    WHEN 'complete' THEN 'Complete'
    WHEN 'pending' THEN 'Pending'
    WHEN 'return' THEN 'Returned'
  END AS "status",
  CASE o."type"
    WHEN 'take' THEN 'Take away'
    WHEN 'eat' THEN 'Eat in'
    WHEN 'save' THEN 'Saved'
    WHEN 'delivery' THEN 'Delivery'
    WHEN 'spend' THEN 'Spend'
    WHEN 'loss' THEN 'Loss'
    WHEN 'reject' THEN 'Reject'
  END AS "type",
  p."name" AS "pos",
  o."paid_at" IS NOT NULL AS "paid",
  ARRAY(
    SELECT DISTINCT l."product_id" FROM "sales_pos_order_lines" l
    WHERE l."org_id" = o."org_id" AND l."order_id" = o."id"
  ) AS "products",
  o."created_at" AS "ordered_at"
FROM "sales_pos_orders" o
JOIN "sales_pos" p ON p."org_id" = o."org_id" AND p."id" = o."pos_id"
WHERE o."buyer_type" = 'customer' AND o."buyer_id" IS NOT NULL;
--> statement-breakpoint
-- Core reads them as erxes_core_reader, its role for plugins' views.
GRANT SELECT ON "sales_customer_deals", "sales_customer_pos_orders" TO erxes_core_reader;
