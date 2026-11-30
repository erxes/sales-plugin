-- Deals as a Data Extensions object (the manifest's `objects`, src/fields.ts): members add
-- fields to them in core, the deal keeps the values in `properties` by field id, and core reads
-- them here as `custom_fields`, with the deal's own columns for formulas and rollups. It reads
-- as its owner, this plugin's role, so the tables' row level security keeps each organisation's.

CREATE VIEW "sales_deal_fields" AS
SELECT
  d."org_id",
  d."id",
  d."name",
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
  d."created_at",
  d."close_date" AS "closes_at",
  d."properties" AS "custom_fields"
FROM "sales_deals" d
JOIN "sales_stages" s ON s."org_id" = d."org_id" AND s."id" = d."stage_id"
JOIN "sales_pipelines" p ON p."org_id" = s."org_id" AND p."id" = s."pipeline_id";
--> statement-breakpoint
GRANT SELECT ON "sales_deal_fields" TO erxes_core_reader;
